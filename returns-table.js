// 報酬率頁 2/6：篩選、表頭、名稱顯示、儲存格與表身繪製（render）
// 匯出圖片副標題用：目前的查詢篩選條件（文字說明）
function filterDesc() {
  const parts = [];
  const q = document.getElementById('q').value.trim();
  if (q) parts.push(`搜尋「${q}」`);
  for (const [k, f] of Object.entries(S.filters)) {
    const c = colByKey[k];
    if (!c || !inView(c)) continue;
    const label = c.label.replace(/<br>/g, '');
    if (f.vals) parts.push(`${label} ${f.vals.length > 5 ? f.vals.slice(0, 5).join('、') + ` 等 ${f.vals.length} 項` : f.vals.join('、')}${c.tags && f.and && f.vals.length > 1 ? '（都要符合）' : ''}`);
    if (f.min != null) parts.push(`${label} ≥ ${f.min}`);
    if (f.max != null) parts.push(`${label} ≤ ${f.max}`);
  }
  return parts.length ? '篩選：' + parts.join('；') : '';
}
// 匯出圖片的主標題：依目前的區域、類別篩選自動組（沒篩選＝預設標題）。例：槓桿型 ETF 含息報酬率、美國債券型 ETF 含息報酬率、市值、債券 ETF 含息報酬率、個股 含息報酬率；
// 只搜尋（沒篩區域、類別）＝「搜尋字」含息報酬率；區域加類別超過 3 項、或標題太長就用「自訂篩選」。其他條件（成立年度、數值範圍、搜尋字）只寫在副標題。VT 頁維持固定標題
const ETF_CATS = ['主動', '市值', '高息', '主題', '槓桿', '反一', '金融', '動能', '中小', '債券'];
function exportTitle() {
  if (!PAGE.custom) return PAGE.exportTitle;
  const reg = (S.filters['區'] && S.filters['區'].vals) || [], catF = S.filters['類'] || {}, cat = catF.vals || [], q = document.getElementById('q').value.trim();
  if (!reg.length && !cat.length) return q ? `「${q}」含息報酬率` : PAGE.exportTitle;
  if (reg.length + cat.length > 3) return '自訂篩選 ETF 含息報酬率';
  const etf = cat.length && cat.every(c => ETF_CATS.includes(c));
  const catTxt = cat.join(catF.and ? '＋' : '、') + (etf && cat.length === 1 ? '型' : '');
  const title = `${reg.join('、')}${catTxt}${etf || !cat.length ? ' ETF' : ''} 含息報酬率`;
  return title.length > 18 ? '自訂篩選 ETF 含息報酬率' : title;
}
// 匯出圖片檔名用：目前的查詢篩選條件（例：_類別-高息+主動_2026≥10_搜尋-00）
function filterTag() {
  const parts = [];
  const q = document.getElementById('q').value.trim();
  if (q) parts.push(`搜尋-${q}`);
  for (const [k, f] of Object.entries(S.filters)) {
    const c = colByKey[k];
    if (!c || !inView(c)) continue;
    const label = c.label.replace(/<br>/g, '');
    if (f.vals) parts.push(`${label}-${f.vals.length > 3 ? f.vals.slice(0, 3).join(c.tags && f.and ? '且' : '+') + `等${f.vals.length}項` : f.vals.join(c.tags && f.and ? '且' : '+')}`);
    if (f.min != null) parts.push(`${label}≥${f.min}`);
    if (f.max != null) parts.push(`${label}≤${f.max}`);
  }
  const tag = parts.join('_').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 80);   // 去掉檔名不能用的字元
  return tag ? '_' + tag : '';
}
function passFilter(r, c, f) {
  if (c.k === 'mkt' && noListing(r)) return true;   // 外匯、加密貨幣沒有掛牌市場，不受篩選影響
  const v = c.get(r);
  if (f.vals && c.tags) {   // 類別：預設任一符合（聯集），and＝勾選的都要有（交集）
    const ts = tagsOf(r);
    if (f.and ? !f.vals.every(t => ts.includes(t)) : !ts.some(t => f.vals.includes(t))) return false;
  } else if (f.vals && !f.vals.includes(v.text)) return false;
  if (f.min != null && (v.sort == null || v.sort < f.min)) return false;
  if (f.max != null && (v.sort == null || v.sort > f.max)) return false;
  return true;
}
function filtered(exceptKey) {
  const q = document.getElementById('q').value.trim().toLowerCase();
  return DATA.rows.filter(r => {
    const ref = PAGE.custom ? REFS.find(k => isRef(r, k)) : null;   // 參考項目（台積電、反一、VT）：勾選＝一律顯示、沒勾＝一律隱藏，不看其他篩選
    if (ref) return S.showRef.includes(ref);
    if (S.proto && ['槓桿', '反一'].includes(tagsOf(r)[0]) && tagsOf(r)[1] !== S.proto) return false;   // 槓桿／反一原型：只留選定的原型
    return Object.entries(S.filters).every(([k, f]) => k === exceptKey || !colByKey[k] || !inView(colByKey[k]) || passFilter(r, colByKey[k], f)) &&
      (!q || (r.代碼 + r.名稱).toLowerCase().includes(q));
  });
}
// 查詢條件的掛牌市場：勾選＝顯示，全勾＝不篩選。和欄名的篩選視窗共用 S.filters.mkt（欄位隱藏時篩選仍有效）
function syncMkt() {
  const order = DATA.marketOrder || [], box = document.getElementById('mktf');
  const present = [...new Set(DATA.rows.filter(r => !noListing(r)).map(r => r.mkt).filter(Boolean))].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  if (box.dataset.key !== present.join('|')) {   // 出現的市場有變才重畫
    box.dataset.key = present.join('|');
    box.innerHTML = '掛牌市場 ' + present.map(m => `<label><input type="checkbox" value="${esc(m)}">${esc(m)}</label>`).join('');
  }
  const vals = S.filters.mkt && S.filters.mkt.vals;
  box.querySelectorAll('input').forEach(b => { b.checked = !vals || vals.includes(b.value); });
}
function cmp(c, dir) {
  return (a, b) => {
    const x = c.get(a).sort, y = c.get(b).sort;
    if (x == null || x === '') return 1; if (y == null || y === '') return -1;
    return (c.num ? x - y : String(x).localeCompare(String(y), 'zh-Hant')) * dir;
  };
}

function head() {
  const vc = visCols();
  const nYear = vc.filter(c => c.year || c.period || c.ytot).length;
  // 群組列：連續的報酬率欄、風險指標欄各一格標題，其餘留白（欄位順序可調整，所以逐段組）
  const grpOf = c => c.year || c.period || c.ytot ? 'ret' : c.risk ? 'risk' : '';
  const runs = [];
  for (const c of vc) { const g = grpOf(c), last = runs[runs.length - 1]; if (last && last.g === g) last.n++; else runs.push({g, n:1}); }
  const retTitle = nYear <= 2 ? `${S.view === 'recent' ? '近期' : ''}報酬率<br><span class="gm">${S.calc === 'simple' ? '不再投入' : '再投入'}</span>`   // 欄位少時用短標題
    : `${S.view === 'recent' ? '近期' : '各年度'}含息報酬率<span class="gm">（${methodName()}）</span>`;
  const th = vc.map(c => {
    const s = S.sortKey === c.k ? (S.sortDir < 0 ? '▼' : '▲') : '⇅';
    return `<th${c.year || c.risk || c.ytot ? ' class="yr"' : c.period ? ' class="yr pd"' : c.k === '名稱' ? ' class="stk"' : ''}><div class="h"><span class="tools"><span class="s" data-sort="${c.k}">${s}</span>` +
      `<button class="f${S.filters[c.k] ? ' on' : ''}" data-f="${c.k}" title="篩選">▾</button></span>` +
      `<span class="lbl" data-sort="${c.k}">${c.label}</span></div></th>`;
  }).join('');
  document.querySelector('#t thead').innerHTML =
    `<tr class="group"><th style="border:none"></th>` +
    runs.map(r => r.g ? `<th colspan="${r.n}" class="grp">${r.g === 'ret' ? retTitle : '風險指標'}</th>` : `<th colspan="${r.n}" style="border:none"></th>`).join('') + `</tr>` +
    `<tr class="cols"><th><input type="checkbox" id="pickAll" title="全選／全不選（目前畫面上的列）"></th>${th}</tr>`;
  // 欄名列固定在群組列下方；群組列高度隨字級改變
  const gh = document.querySelector('#t thead tr.group').offsetHeight;
  document.querySelectorAll('#t thead tr.cols th').forEach(th => th.style.top = gh + 'px');
}

// 名稱是否放得進 9 個中文字的寬度（依實際字型量測，結果快取）
const nameCtx = document.createElement('canvas').getContext('2d'), nameFit = {};
function nameClass(t) {   // 名稱樣式：放得下＝''、縮小一級＝' sm'、縮小一級後還放不下＝' wrap'（折成兩行，不用 … 截斷）
  if (!(t in nameFit)) {
    const cs = getComputedStyle(document.body);
    nameCtx.font = `${cs.fontSize} ${cs.fontFamily}`;
    const ratio = nameCtx.measureText(t).width / nameCtx.measureText('國'.repeat(9)).width;
    nameFit[t] = ratio <= 1.0 + .005 ? '' : ratio <= 1 / .86 ? ' sm' : ' wrap';
  }
  return nameFit[t];
}
// 折行的名稱：換行放在「英文／數字 → 中文」的交界（如 ProShares⏎兩倍納斯達克100）；有多個交界時取兩行寬度較大者最小的，沒有交界就交給瀏覽器依欄寬折
// 名稱旁的小標示：紅色驚嘆號＝資料異常（如證交所讀取失敗、沿用舊資料），旗標＝Yahoo 記錄的分割（日期、比例）
function flagsHtml(r) {
  const splitText = ([d, x]) => `${d.replace(/-/g, '/')} ${x >= 1 ? `1 拆 ${+x.toFixed(4)}` : `${+(1 / x).toFixed(4)} 合 1`}`;
  return (r.stale ? `<span class="flag bad" title="${esc(r.stale)}">!</span>` : '') +
    (r.splits && r.splits.length ? `<span class="flag" title="${esc('股票分割（已調整歷史價格）：' + r.splits.map(splitText).join('；'))}">⚑</span>` : '');
}
function nameHtml(t) {
  // 英文開頭（發行商，如 Vanguard、ProShares、Invesco、iShares、T-Rex）＋後面的品名：統一分兩行，英文（略小）在上、中文品名在下
  const m = /^([A-Za-z][A-Za-z-]{2,}[A-Za-z])(?![A-Za-z])(.+)$/.exec(t);
  if (m) {
    if (S.issuer) {   // 顯示發行商：手機分兩行，電腦／平板同一行（<br> 由樣式依螢幕寬度隱藏）
      const rc = nameClass(m[2]);
      return `<span class="nm two${rc ? ' sm' : ''}"><span class="en">${esc(m[1])}</span><br>${esc(m[2])}</span>`;
    }
    t = m[2];   // 不顯示發行商：只留品名（儲存格的 title 仍是全名）
  }
  const cls = nameClass(t);
  if (cls !== ' wrap') return `<span class="nm${cls}">${esc(t)}</span>`;
  let best = -1, bw = Infinity;
  for (let i = 1; i < t.length; i++) {
    if (!/[A-Za-z0-9)）%]/.test(t[i - 1]) || !/[一-鿿]/.test(t[i])) continue;
    const w = Math.max(nameCtx.measureText(t.slice(0, i)).width, nameCtx.measureText(t.slice(i)).width);
    if (w < bw) { bw = w; best = i; }
  }
  return `<span class="nm wrap">${best < 0 ? esc(t) : esc(t.slice(0, best)) + '<br>' + esc(t.slice(best))}</span>`;
}
function cell(c, r) {
  const v = c.get(r);
  switch (c.k) {
    case '市類': case '區類': return `<td class="c" title="${esc(tagsOf(r).join('、'))}">${esc(v.text)}</td>`;
    case '區': return r.區 === '全球' ? `<td class="c"><span class="chip">全球</span></td>` : `<td class="c r-${r.區}">${r.區}</td>`;   // 全球比較特別：圓角標籤；其餘區域只有文字顏色
    case 'mkt': return `<td class="c">${r.mkt && !noListing(r) ? `<span class="m-${r.mkt}">${esc(r.mkt)}</span>` : ''}</td>`;
    case '類': { const ts = tagsOf(r), t = ts[0] || '';   // 只顯示第一個（主要）類別；完整類別放在 title，篩選、排序、資料都不變
      return `<td class="c${t.length > 2 ? ' tsm' : ''}"${ts.length > 1 ? ` title="${esc(ts.join('、'))}"` : ''}>${t ? `<span class="t-${t}">${esc(t)}</span>` : ''}</td>`; }
    case '除息': return `<td class="c div">${r.除息 || ''}</td>`;
    case '代碼': return `<td>${esc(v.text)}</td>`;
    case 'wt': return `<td class="r">${v.sort == null ? '' : v.text}</td>`;   // 權重不是報酬，不上漲跌色
    case 'divYtd': return `<td class="r div">${v.sort == null ? '' : v.text}</td>`;
    case 'vol': case 'volYtd': {   // 波動度不是報酬，不上漲跌色；整份清單最高的 1/5 標紅（粗體），前三名再加由深到淺的淡紅底。波動度低不是壞事，不另外標色
      const cut = v.sort == null || S.rank === 'off' ? null : quintileCuts(c), band = cut && v.sort >= cut.hi ? ' vol-hi' + rkN(cut.top, v.sort) : '';
      return `<td class="r yr${band}">${v.sort == null ? (v.text === '(空白)' ? '' : `<span class="note">${v.text}</span>`) : v.text}</td>`;
    }
    case 'sharpe': return `<td class="r yr ${rankClass(c, v) || (v.sort < 0 ? 'neg' : '')}" title="（近一年報酬率 − 無風險利率 ${S.rf}%）÷ 近一年年化波動">${v.sort == null ? (v.text === '(空白)' ? '' : `<span class="note">${v.text}</span>`) : v.text}</td>`;
    case 'since': return `<td class="c"${r.since ? ` title="${r.since}"` : ''}>${r.since ? v.text : ''}</td>`;
    case '名稱': return `<td class="stk" title="${esc(v.text)}">${nameHtml(v.text)}` +
      `${r.custom ? '<span class="tag">自訂</span>' : ''}${flagsHtml(r)}</td>`;
    case 'nav': return `<td class="r"${r.nav ? ` title="${r.nav.d ? `${r.nav.d.replace(/(\d{4})(\d\d)(\d\d)/, '$1/$2/$3')} ${r.nav.t} ` : ''}預估淨值${r.nav.prev ? `；前一營業日淨值 ${fmtNum(r.nav.prev)}` : ''}"` : ''}>${r.nav ? v.text : ''}</td>`;
    case 'aum': return `<td class="r"${v.sort == null ? '' : ` title="${r.nav && r.nav.u ? `發行 ${fmtInt(r.nav.u / 1000)} 千單位 × 淨值 ${fmtNum(r.nav.v)}` : 'Yahoo 基金資產規模，依匯率換算成台幣'}"`}>${v.sort == null ? '' : (r.nav && r.nav.u ? '' : '≈') + v.text}</td>`;
    case 'prem': return v.sort == null ? '<td></td>' : `<td class="r ${v.sort < 0 ? 'neg' : 'pos'}" title="正＝溢價（市價高於淨值），負＝折價">${v.text}</td>`;
    case 'price': return r._est ? `<td class="r" title="依加權指數即時漲跌估算">≈${v.text}</td>` : `<td class="r">${r.error ? '' : v.text}</td>`;
    case 'chg': return `<td class="r ${rankClass(c, v) || (r.chg < 0 ? 'neg' : 'pos')}">${r.chg == null ? '' : v.text}</td>`;   // 單日漲跌也依排名上色
  }
  if (v.sort == null) return `<td class="r yr note">${v.text === '(空白)' ? '' : v.text}</td>`;
  const cl = rankClass(c, v) || (v.sort < 0 ? 'neg' : v.sort < 10 ? 'lowpos' : 'pos');   // 排名最前／最後的 1/5 用排名顏色，其餘依正負
  return `<td class="r yr ${cl}${v.partial ? ' partial' : ''}"${v.partial ? ` title="${c.ytot ? `只含 ${v.n} 個年度（其餘年度尚未上市）` : `${r.listed} 上市起算`}"` : ''}>${v.text}</td>`;
}

// 目前排序的欄位（排序欄不在畫面上時用預設排序）
const sortCol = () => colByKey[S.sortKey] && inView(colByKey[S.sortKey]) ? colByKey[S.sortKey] : colByKey[defaultSort()];
// 排名上色：各欄用整份預設清單（有數值的）的百分位數當門檻——第 80 百分位以上＝最高 1/5、第 20 百分位以下＝最低 1/5；
// 門檻固定、不受篩選影響，每次繪製重算一次（切換算法、年度範圍、近期選項後的值也跟著變）
let cutCache = {}, rankRows = null;   // rankRows：目前表格顯示的列（排名範圍選「目前篩選」時用）
function quintileCuts(c) {
  if (!cutCache[c.k]) {
    const vs = (S.rank === 'view' && rankRows ? rankRows : BASE).map(r => c.get(r).sort).filter(x => x != null).sort((a, b) => a - b), n = vs.length;
    const d = [...new Set(vs)];   // 不重複的值：前三名（並列算同一名）
    cutCache[c.k] = n >= 5 ? {hi:vs[Math.min(n - 1, Math.floor(n * 0.8))], lo:vs[Math.max(0, Math.ceil(n * 0.2) - 1)], top:d.slice(-3).reverse(), bot:d.slice(0, 3)} : {hi:Infinity, lo:-Infinity, top:[], bot:[]};   // top／bot＝最高、最低的前三名
  }
  return cutCache[c.k];
}
// 哪些欄位的哪一端要標顏色：報酬率欄兩端都標（最高 1/5 粗體紅、最低 1/5 墨綠）；回撤、距 52 週高點只標最差的一端（墨綠）；距 52 週低點只標漲最多的一端（粗體紅）
const rankRule = c => c.year || c.period || c.ytot || c.k === 'chg' ? {up:1, dn:1} : c.k === 'lo52' ? {up:1} : ['hi52', 'mdd1', 'mdd3'].includes(c.k) ? {dn:1} : null;
const rkN = (list, x) => { const i = list.indexOf(x); return i >= 0 ? ' rk-' + (i + 1) : ''; };   // rk-1／2／3：該端的第一、二、三名，再加由深到淺的底色
function rankClass(c, v) {
  const rule = v.sort == null || S.rank === 'off' ? null : rankRule(c);
  if (!rule) return '';
  const cut = quintileCuts(c);
  // 紅漲綠跌：正值才會是紅、負值才會是綠——整欄都是正的就不會有綠色，整欄都是負的就不會有紅色
  return rule.up && v.sort > 0 && v.sort >= cut.hi ? 'rk-up' + rkN(cut.top, v.sort) : rule.dn && v.sort < 0 && v.sort <= cut.lo ? 'rk-dn' + rkN(cut.bot, v.sort) : '';
}
function body() {
  cutCache = {};
  const sc = sortCol();
  const rows = filtered().sort(cmp(sc, S.sortDir));
  rankRows = rows;
  document.body.classList.toggle('rk-swap', S.swap);
  document.getElementById('yFrom').value = S.yFrom; document.getElementById('yTo').value = S.yTo;
  const sf = S.filters.since || {};
  for (const [id, k] of [['sinceMin', 'min'], ['sinceMax', 'max']]) {
    const el = document.getElementById(id);
    if (document.activeElement !== el) el.value = sf[k] ?? '';
  }
  syncMkt();
  const pk = picked(), vc = visCols();
  // 表頭勾選框：依目前畫面上（篩選後）的列——全部勾選＝打勾，部分勾選＝「−」
  const pa = document.getElementById('pickAll'), nPk = rows.filter(r => pk.has(r.代碼)).length;
  if (pa) { pa.checked = rows.length > 0 && nPk === rows.length; pa.indeterminate = nPk > 0 && nPk < rows.length; }
  document.querySelector('#t tbody').innerHTML = rows.map(r =>
    `<tr class="${tagsOf(r)[0] || ''}${r.custom ? ' custom' : ''}${pk.has(r.代碼) ? ' picked' : ''}"><td class="c"><input type="checkbox" data-pick="${r.代碼}" ${pk.has(r.代碼) ? 'checked' : ''}>` +
    `<button class="rm" data-rm="${r.代碼}" title="從我的清單移除">✕</button></td>` +
    vc.map(c => cell(c, r)).join('') + `</tr>`).join('');
  const si = vc.indexOf(sc) + 1;   // 排序欄（第 0 欄是勾選）
  if (si) document.querySelectorAll('#t thead tr.cols, #t tbody tr').forEach(tr => tr.cells[si] && tr.cells[si].classList.add('sorted'));
  document.getElementById('info').textContent =
    `顯示 ${rows.length} / ${DATA.rows.length} 檔 · 勾選 ${pk.size} · ` +
    (S.view === 'recent' ? '近期＝最新收盤日往回推算，年化＝換算成平均每年' : '今年為年初至今，斜體＝上市當年');
  document.querySelector('.span').style.display = S.view === 'recent' ? 'none' : '';   // 年度範圍與「期間總報酬」同一組
  document.querySelector('.multi').style.display = S.view === 'recent' ? '' : 'none';
  document.querySelector('#t tfoot').innerHTML =
    `<tr><td colspan="${vc.length + 1}"><div><b>資料時間</b>　${marketText(rows)}` +
    `<span class="gen">${genText()}</span></div></td></tr>`;
  save();
}
const render = () => { head(); body(); };


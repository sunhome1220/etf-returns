// 報酬率頁 3/6：彈出選單（篩選、欄位）、表頭／表身事件、查詢列顯示、字體大小、匯出圖片
// 只列出目前表格中有出現的市場
function marketText(rows) {
  const m = DATA.markets || {}, order = DATA.marketOrder || [];
  const present = new Set(rows.map(r => r.mkt).filter(Boolean));
  const names = order.concat(Object.keys(m).filter(k => !order.includes(k)));
  return names.filter(k => present.has(k) && m[k]).map(k => m[k].text).join('　｜　') || '—';
}

function popAt(btn, html) {
  closePop();
  const pop = document.createElement('div');
  pop.className = 'pop';
  pop.innerHTML = html;
  document.body.appendChild(pop);
  const rc = btn.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(rc.left + scrollX, scrollX + innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = (rc.bottom + scrollY + 4) + 'px';
  pop.addEventListener('click', e => e.stopPropagation());
  return pop;
}
function closePop() { document.querySelectorAll('.pop').forEach(p => p.remove()); }
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function openFilter(k, btn) {
  const c = colByKey[k];
  // 選項來自「其他欄位篩選後」的資料，與 Excel 相同
  const base = filtered(k);
  const seen = new Map();
  const opts = r => c.tags ? tagsOf(r) : [c.get(r).text].filter(t => c.k !== 'mkt' || !noListing(r));   // 類別的選項是單一類別
  base.slice().sort(cmp(c, 1)).forEach(r => opts(r).forEach(t => { if (!seen.has(t)) seen.set(t, true); }));
  const f = S.filters[k] || {};
  const allowed = f.vals ? new Set(f.vals) : null;
  const pop = popAt(btn, `
    <div class="ttl">${c.label.replace('<br>', '')}</div>
    <div class="row"><button data-a="asc">${c.num ? '小→大' : 'A→Z'}</button><button data-a="desc">${c.num ? '大→小' : 'Z→A'}</button></div>
    ${c.num ? (() => {   // 數字欄：≥／≤ 範圍；提示依欄位（成立年度填年份、報酬率填 %）
      const hint = c.k === 'since' ? '年份' : c.k === 'price' || c.k === 'divYtd' ? '元' : '%';
      return `<div class="row rng"><label>≥<input type="number" step="any" id="fmin" placeholder="${hint}" value="${f.min ?? ''}"></label>` +
        `<label>≤<input type="number" step="any" id="fmax" placeholder="${hint}" value="${f.max ?? ''}"></label></div>`;
    })() : ''}
    ${c.tags ? `<div class="row mode"><label><input type="radio" name="fmode" value="or" ${f.and ? '' : 'checked'}>任一符合</label><label><input type="radio" name="fmode" value="and" ${f.and ? 'checked' : ''}>都要符合</label></div>` : ''}
    <div class="row"><input type="search" id="fq" placeholder="搜尋選項"></div>
    <div class="row"><button data-a="all">全選</button><button data-a="none">全不選</button></div>
    <div class="list">${[...seen.keys()].map(t =>
      `<label><input type="checkbox" value="${esc(t)}" ${!allowed || allowed.has(t) ? 'checked' : ''}>${esc(t)}</label>`).join('')}</div>
    <div class="row"><button data-a="clear">清除此篩選</button><button data-a="ok"><b>確定</b></button></div>`);
  const boxes = () => [...pop.querySelectorAll('.list input')];
  pop.querySelector('#fq').addEventListener('input', e => {
    const q = e.target.value.toLowerCase();
    boxes().forEach(b => b.parentElement.style.display = b.value.toLowerCase().includes(q) ? '' : 'none');
  });
  pop.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    const shown = boxes().filter(b => b.parentElement.style.display !== 'none');
    if (a === 'all') shown.forEach(b => b.checked = true);
    if (a === 'none') shown.forEach(b => b.checked = false);
    if (a === 'asc' || a === 'desc') { S.sortKey = k; S.sortDir = a === 'asc' ? 1 : -1; closePop(); render(); }
    if (a === 'clear') { delete S.filters[k]; closePop(); render(); }
    if (a === 'ok') {
      const nf = {};
      // 只更新清單中出現的項目；被其他篩選隱藏的項目維持原狀
      const every = new Set(DATA.rows.flatMap(opts));
      const next = new Set(allowed || every);
      boxes().forEach(b => b.checked ? next.add(b.value) : next.delete(b.value));
      if (next.size < every.size) nf.vals = [...next];
      if (nf.vals && c.tags && pop.querySelector('input[name=fmode]:checked').value === 'and') nf.and = true;
      if (c.num) {
        const mn = pop.querySelector('#fmin').value, mx = pop.querySelector('#fmax').value;
        if (mn !== '') nf.min = +mn;
        if (mx !== '') nf.max = +mx;
      }
      if (Object.keys(nf).length) S.filters[k] = nf; else delete S.filters[k];
      closePop(); render();
    }
  });
}

function openCols(btn) {
  // 勾選＝顯示；↑↓＝調整順序（報酬率欄整組移動）
  const listHtml = () => {
    const us = units(), vis = orderedCols().filter(inView);
    return us.filter(u => vis.some(c => unitOf(c) === u)).map((u, i, arr) => {
      const mv = `<span class="mv"><button data-mv="${u}" data-d="-1" ${i ? '' : 'disabled'} title="往前（左）移">↑</button><button data-mv="${u}" data-d="1" ${i < arr.length - 1 ? '' : 'disabled'} title="往後（右）移">↓</button></span>`;
      const box = c => `<label><input type="checkbox" value="${c.k}" ${S.hiddenCols.includes(c.k) ? '' : 'checked'}>${c.label.replace(/<br>/g, '')}</label>`;
      const cs = vis.filter(c => unitOf(c) === u);
      return UNIT_NAME[u] ? `<div class="it grp"><span class="gname">${UNIT_NAME[u]}</span>${mv}</div><div class="sub">${cs.map(box).join('')}</div>`
        : `<div class="it">${box(cs[0])}${mv}</div>`;
    }).join('');
  };
  const pop = popAt(btn, `<div class="ttl">顯示欄位與順序</div>
    <div class="row"><button data-a="all">全選</button><button data-a="none">全不選</button><button data-a="order">預設順序</button></div>
    <div class="list">${listHtml()}</div>`);
  pop.style.width = '250px';
  const sync = () => { S.hiddenCols = [...pop.querySelectorAll('.list input')].filter(b => !b.checked).map(b => b.value); render(); };
  pop.addEventListener('change', sync);
  pop.addEventListener('click', e => {
    const m = e.target.closest('[data-mv]');
    if (m) {   // 和前／後一個（目前模式看得到的）單位交換
      const us = units(), vis = new Set(orderedCols().filter(inView).map(unitOf)), shown = us.filter(u => vis.has(u));
      const i = shown.indexOf(m.dataset.mv), j = i + +m.dataset.d;
      if (j < 0 || j >= shown.length) return;
      const a = us.indexOf(shown[i]), b = us.indexOf(shown[j]);
      [us[a], us[b]] = [us[b], us[a]];
      S.colOrder = us; render();
      const list = pop.querySelector('.list'), top = list.scrollTop;
      list.innerHTML = listHtml(); list.scrollTop = top;
      return;
    }
    const a = e.target.dataset.a; if (!a) return;
    if (a === 'order') { delete S.colOrder; render(); pop.querySelector('.list').innerHTML = listHtml(); return; }
    pop.querySelectorAll('.list input').forEach(b => b.checked = a === 'all');
    sync();
  });
}

document.querySelector('#t thead').addEventListener('click', e => {
  const fb = e.target.closest('[data-f]');
  if (fb) { e.stopPropagation(); openFilter(fb.dataset.f, fb); return; }
  const sb = e.target.closest('[data-sort]');
  if (sb) {
    const k = sb.dataset.sort;
    if (S.sortKey === k) S.sortDir = -S.sortDir; else { S.sortKey = k; S.sortDir = colByKey[k].num ? -1 : 1; }
    render();
  }
});
document.querySelector('#t thead').addEventListener('change', e => {
  if (e.target.id !== 'pickAll') return;
  const vis = filtered().map(r => r.代碼), pk = picked();
  vis.forEach(c => e.target.checked ? pk.add(c) : pk.delete(c));
  S.picked = [...pk]; render();
});
document.querySelector('#t tbody').addEventListener('change', e => {
  const code = e.target.dataset.pick; if (!code) return;
  const pk = picked();
  e.target.checked ? pk.add(code) : pk.delete(code);
  S.picked = [...pk]; render();
});
const optBtn = document.getElementById('optBtn');
function applyCollapsed() {
  document.body.classList.toggle('collapsed', S.collapsed);
  optBtn.textContent = S.collapsed ? '顯示查詢選項 ▾' : '隱藏查詢選項 ▴';
}
optBtn.onclick = () => { S.collapsed = !S.collapsed; applyCollapsed(); save(); };
applyCollapsed();
// 表格字級：0 為預設，每級 1px，範圍 −3～+5
const FZ_MIN = -3, FZ_MAX = 5;
function applyFz() {
  document.documentElement.style.setProperty('--fz', S.fz + 'px');
  document.getElementById('fzDown').disabled = S.fz <= FZ_MIN;
  document.getElementById('fzUp').disabled = S.fz >= FZ_MAX;
}
S.fz = Math.max(FZ_MIN, Math.min(FZ_MAX, +S.fz || 0));
applyFz();
const tableWrap = document.getElementById('t').parentElement;   // 往右捲動時，固定的名稱欄才加陰影（樣式 .hs）
tableWrap.addEventListener('scroll', () => tableWrap.classList.toggle('hs', tableWrap.scrollLeft > 0), {passive:true});
document.getElementById('fzDown').onclick = () => { S.fz--; applyFz(); render(); };
document.getElementById('fzUp').onclick = () => { S.fz++; applyFz(); render(); };
document.getElementById('colBtn').onclick = e => { e.stopPropagation(); openCols(e.currentTarget); };
// ---- 匯出圖片：依目前畫面（篩選、排序、欄位）把表格畫成 PNG，方便分享 ----
async function exportImage() {
  // 副標題：期間、算法、資料日期與篩選條件（排序一目了然——排序欄有底色與 ▼／▲——不再另外說明）；表格下方：目前算法說明
  const sub = [S.view === 'recent' ? '近期報酬率' : `各年度報酬率（${S.yFrom === S.yTo ? S.yFrom : S.yFrom + '～' + S.yTo}）`,
    methodName(), `資料日期 ${DATA.updated.slice(0, 10)}`, filterDesc()].filter(Boolean).join('・');
  const how = S.calc === 'simple'
    ? '算法：股息不再投入＝（該年最後收盤價＋當年除息合計−前一年最後收盤價）÷ 前一年最後收盤價；股息領了不再買回，以除息日歸年。'
    : '算法：股息再投入＝該年最後還原收盤價 ÷ 前一年最後還原收盤價 − 1；假設股息於除息日以當日價格買回（同報酬指數，實際入帳會晚數週）。';
  await TableImage.exportTable({
    table:document.getElementById('t'), skipCols:1, sortDir:S.sortDir, title:exportTitle(), sub,
    note:how + '\n' + (S.view === 'recent'
      ? '近期：以最新收盤日往回推 7 天、1／3／6／12／36／60 個月，起點取該日或之前最後一個交易日收盤；年化＝(1＋累積)^(1/年數)−1。'
      : '今年為年初至今；斜體＝上市當年，從上市首日收盤起算。'),
    foot:document.querySelector('#t tfoot td').textContent.replace(genText(), '').trim() + '　' + genText(),
    filename:`${PAGE.file}-${DATA.updated.slice(0, 10).replace(/\//g, '')}${filterTag()}.png`,
  });
}
document.getElementById('expBtn').onclick = () => exportImage().catch(e => alert('匯出失敗：' + e.message));

// 報酬率頁（returns.html／vt.html 共用）1/6：資料、欄位定義、狀態 S（含舊版轉換）、欄位顯示與順序。依序載入：state → table → ui → calc → live → returns
// 「各年度含息報酬率」頁（template.html／returns.html）的程式。
// DATA（排程資料）與 PROXY（資料代理網址）由頁面內嵌的 <script> 先定義；
// 共用的證交所即時報價、ETF 淨值、日期推算在 market.js。
const years = DATA.years;
// 數字一律顯示 S.dec 位小數（1 或 2），整欄小數點對齊
const fmtNum = v => v >= 10000 ? v.toLocaleString('en-US', {minimumFractionDigits:S.dec, maximumFractionDigits:S.dec}) : v.toFixed(S.dec);
const fmtInt = v => Math.round(v).toLocaleString('en-US');   // 整數（規模等），不跟小數位數設定
const fmtAum = a => a >= 10000 ? (a / 10000).toFixed(a >= 100000 ? 0 : 1).replace(/\.0$/, '') + '兆' : fmtInt(a) + '億';   // 規模（a 為億元）：萬億以上用兆（2.6兆），其餘億（6,056億）
const fmtPct = v => v.toFixed(S.dec) + '%';

// 類別可以有多個（最多 3 個，以「、」分隔），第一個是主要類別（顏色、排序依它）
const OLD_TAG = {'個股-科':'個股', '個股-穩':'個股', '指數':'市值'};   // 舊類別名稱（已併入新名稱）：瀏覽器裡存的篩選、自訂項目也跟著對應
const tagsOf = r => [...new Set(String(r.類 || '').split(/[、,，/／]/).map(s => s.trim()).filter(Boolean).map(t => OLD_TAG[t] || t))];
const pickV = x => S.calc === 'simple' && x.s != null ? x.s : x.v;   // 指數等沒有 s 的沿用 v
// 成立前的年度：前一年寫「2025年成立」、更早寫「尚未成立」（舊格式「25年5月成立」「-未成立」一併轉換）
const noteText = n => n === '-未成立' ? '尚未成立' : n.replace(/^(\d{2})年\d+月成立$/, '20$1年成立');
function yearValue(r, y) {
  const x = r.returns && r.returns[y];
  if (!x) return {sort:null, text:'(空白)'};
  if (x.note) return {sort:null, text:noteText(x.note)};
  const v = pickV(x);
  return {sort:v, text:fmtPct(v), partial:x.partial};
}
const PERIODS = [['w1', '近一週'], ['m1', '近一月'], ['m3', '近三月'], ['m6', '近半年'], ['y1', '近一年'],
  ['y2', '近兩年<br>累積'], ['y2a', '近兩年<br>年化', 2], ['y3', '近三年<br>累積'], ['y3a', '近三年<br>年化', 3], ['y5', '近五年<br>累積'], ['y5a', '近五年<br>年化', 5],
  ['y10', '近十年<br>累積'], ['y10a', '近十年<br>年化', 10]];
const RISK = [['hi52', '距52週<br>高點'], ['lo52', '距52週<br>低點'], ['mdd1', '近一年<br>最大回撤'], ['mdd3', '近三年<br>最大回撤'], ['vol', '近一年<br>年化波動'], ['volYtd', '今年<br>年化波動']];
// 每個欄位：sort = 排序值，text = 顯示/篩選文字
const REFS = ['2330', '反一', '報酬指數', 'VT'];
const isRef = (r, k) => k === '反一' || k === '報酬指數' ? tagsOf(r)[0] === k : r.代碼 === k;   // 參考項目：台積電 2330、反一與報酬指數（主要類別）、VT
const NO_LISTING = ['外匯', '加密貨幣', '模擬'], noListing = r => NO_LISTING.includes(r.mkt);
const cols = [
  // 區域＋主要類別（如「美國｜市值」）：預設隱藏，叫出來後可用欄名的篩選一次勾選特定組合（完整類別在滑鼠提示）
  // 掛牌市場＋主要類別（如「台股｜主動」）：預設隱藏，叫出來後可用欄名的篩選一次勾選特定組合（例：台股｜高息、美股｜市值）
  {k:'市類', label:'掛牌市場<br>＋類別', get:r => { const t = `${r.mkt || ''}｜${tagsOf(r)[0] || ''}`; return {sort:t, text:t}; }},
  {k:'區類', label:'區域<br>＋類別', get:r => { const t = `${r.區}｜${tagsOf(r)[0] || ''}`; return {sort:t, text:t}; }},
  {k:'區', label:'區域', get:r => ({sort:r.區, text:r.區})},
  // 外匯、加密貨幣不是交易所掛牌：掛牌市場欄空白、不受掛牌市場篩選影響（用「類別」篩）
  // 掛牌市場（台股／美股／英股）：交易所所在的市場，和「區域」（標的投資的地區）不同，如 00646 區域美國、在台股掛牌
  {k:'mkt', label:'掛牌<br>市場', get:r => noListing(r) ? {sort:'', text:'(空白)'} : ({sort:r.mkt || '', text:r.mkt || '(空白)'})},
  {k:'類', label:'類別', tags:true, get:r => ({sort:r.類, text:tagsOf(r).join('、')})},
  {k:'除息', label:'除息', get:r => ({sort:r.除息 || '', text:r.除息 || '(空白)'})},
  // 今年已除息：今年除息日已過的每股股息合計（元），與 build.py 相同
  {k:'divYtd', label:'今年<br>已除息', num:true, get:r => r.divYtd == null ? {sort:null, text:'(空白)'} : {sort:r.divYtd, text:String(+r.divYtd.toFixed(3))}},
  {k:'代碼', label:'代碼', get:r => ({sort:r.代碼, text:r.代碼})},
  {k:'名稱', label:'名稱', get:r => ({sort:r.名稱, text:r.名稱})},
  // 成立年度：Yahoo 該檔最早交易日（firstTradeDate）的年份
  // VT 前 10 大頁才有：該檔在 VT 的權重（約略值，VT 本身為 100%）
  ...(PAGE.weight ? [{k:'wt', label:'VT<br>權重', num:true, get:r => r.wt == null ? {sort:null, text:'(空白)'} : {sort:r.wt, text:r.wt.toFixed(r.wt >= 10 ? 0 : 2) + '%'}}] : []),
  {k:'since', label:'成立<br>年度', num:true, get:r => r.since ? {sort:+r.since.slice(0, 4), text:r.since.slice(0, 4)} : {sort:null, text:'(空白)'}},
  {k:'price', label:'現價', num:true, get:r => r.error ? {sort:null, text:'(無資料)'} : {sort:r.price, text:r.mkt === '外匯' ? r.price.toFixed(4) : fmtNum(r.price)}},
  // 淨值：台股 ETF（證交所預估淨值，盤中即時）；折溢價＝現價 ÷ 淨值 − 1
  {k:'nav', label:'淨值', num:true, get:r => r.nav ? {sort:r.nav.v, text:fmtNum(r.nav.v)} : {sort:null, text:'(空白)'}},
  {k:'prem', label:'折溢價', num:true, get:r => r.nav && r.price ? {sort:(r.price / r.nav.v - 1) * 100, text:fmtPct((r.price / r.nav.v - 1) * 100)} : {sort:null, text:'(空白)'}},
  // 規模（億元台幣）：台股 ETF＝證交所發行受益權單位數 × 淨值；美、英股 ETF＝Yahoo 基金資產規模依匯率換算（排程更新，有些 ETF 沒有）
  {k:'aum', label:'規模<br>(台幣)', num:true, get:r => {
    const a = r.nav && r.nav.u ? r.nav.u * r.nav.v / 1e8 : r.aumX;   // 台股：發行單位數 × 淨值；美英股：Yahoo 資產規模依匯率換算
    return a ? {sort:a, text:fmtAum(a)} : {sort:null, text:'(空白)'};
  }},
  {k:'chg', label:'最後交易<br>日漲跌', num:true, get:r => r.chg == null ? {sort:null, text:'(無資料)'} : {sort:r.chg, text:fmtPct(r.chg)}},
  ...years.map(y => ({k:'y' + y, year:y, label:String(y), num:true, get:r => yearValue(r, y)})),
  // 近期模式的「今年」＝今年年度報酬率（年初至今），勾選才顯示
  // 期間總報酬：所選年度範圍內各年度報酬率連乘（只有勾選「期間總報酬」才顯示）；缺的年度（上市前）不算，斜體＝不是整段期間
  {k:'ytot', ytot:true, label:'期間<br>總報酬', num:true, get:r => {
    const ys = years.filter(y => y >= S.yFrom && y <= S.yTo), vs = ys.map(y => yearValue(r, y).sort).filter(v => v != null);
    if (!vs.length) return {sort:null, text:'(空白)'};
    const v = (vs.reduce((p, x) => p * (1 + x / 100), 1) - 1) * 100;
    return {sort:v, text:fmtPct(v), partial:vs.length < ys.length, n:vs.length};
  }},
  {k:'pytd', period:true, multi:'ytd', label:'今年', num:true, get:r => yearValue(r, years[0])},
  // 近期報酬率；n = 年化的年數
  // multi：近三年／近五年的累積（cum）、年化（ann），由查詢選項決定是否顯示
  ...PERIODS.map(([k, label, n]) => ({k:'p' + k, period:true, multi:n ? 'ann' : /^y(2|3|5|10)$/.test(k) ? 'cum' : null, label, num:true, get:r => {
    const x = r.recent && r.recent[n ? k.slice(0, -1) : k];
    if (!x) return {sort:null, text:'(空白)'};
    if (x.note) return {sort:null, text:x.note};
    let v = pickV(x);
    if (v == null) return {sort:null, text:'(空白)'};
    if (n) v = (Math.pow(1 + v / 100, 1 / n) - 1) * 100;
    return {sort:v, text:fmtPct(v)};
  }})),
  // 風險指標（排在報酬率後面，兩種模式都顯示）
  ...RISK.map(([k, label]) => ({k, risk:true, label, num:true, get:r => {
    const x = r.risk && r.risk[k];
    if (!x) return {sort:null, text:'(空白)'};
    if (x.note) return {sort:null, text:x.note};
    const v = pickV(x);
    return {sort:v, text:fmtPct(v)};
  }})),
  // Sharpe（近一年）＝（近一年報酬率 − 無風險利率 S.rf）÷ 近一年年化波動；報酬依「股息再投入／不再投入」，波動度用還原價日報酬
  {k:'sharpe', label:'近一年<br>Sharpe', num:true, risk:true, get:r => {
    const y = r.recent && r.recent.y1, vol = r.risk && r.risk.vol;
    if (!y || y.note || !vol || vol.note || !(vol.v > 0)) return {sort:null, text:!y || y.note ? ((y && y.note) || '(空白)') : (vol && vol.note) || '(空白)'};
    const v = pickV(y); if (v == null) return {sort:null, text:'(空白)'};
    const s = (v - S.rf) / vol.v; return {sort:s, text:s.toFixed(2)};
  }},
];
const colByKey = Object.fromEntries(cols.map(c => [c.k, c]));

// 狀態（存在瀏覽器，每天重新產生網頁後仍保留）
const S = load() || {};
S.sortKey = S.sortKey || PAGE.sort || 'y' + years[0];
S.sortDir = S.sortDir || -1;
S.filters = S.filters || {};      // k -> {vals:[允許的文字] | null, min, max}；類別另有 and（true＝都要符合）
if (S.filters.類 && S.filters.類.vals) S.filters.類.vals = [...new Set(S.filters.類.vals.map(t => OLD_TAG[t] || t))];   // 舊類別名稱（指數→市值、個股-科／個股-穩→個股）
S.picked = S.picked || [];        // 勾選的代碼
delete S.mode;                    // 「只看／隱藏勾選」已移除
S.hiddenCols = S.hiddenCols || [];
// 手機預設隱藏區域、類別、除息（可從「欄位」叫回）；只在使用者沒自訂過欄位時套用一次
const MOBILE_HIDDEN = ['市類', '區類', '區', 'mkt', '類', '除息', 'divYtd', 'since', 'nav', 'prem', 'aum', 'sharpe', ...RISK.map(x => x[0])];
const defaultHidden = () => [...(innerWidth < 600 ? MOBILE_HIDDEN : ['市類', '區類', 'mkt']), ...(PAGE.custom ? [] : ['nav', 'prem'])];   // 掛牌市場欄電腦也預設不顯示（改用上方查詢條件）；固定清單的頁面沒有淨值
if (!S.colsV) { if (!S.hiddenCols.length) S.hiddenCols = defaultHidden(); S.colsV = 4; }
if (S.colsV === 2) { if (innerWidth < 600 && !S.hiddenCols.includes('since')) S.hiddenCols.push('since'); S.colsV = 3; }   // 新增的成立年度欄，手機預設也隱藏
if (S.colsV === 3) { if (innerWidth < 600 && !S.hiddenCols.includes('divYtd')) S.hiddenCols.push('divYtd'); S.colsV = 4; }   // 新增的今年已除息欄，手機預設也隱藏
if (S.colsV === 4) { if (innerWidth < 600) RISK.forEach(([k]) => S.hiddenCols.includes(k) || S.hiddenCols.push(k)); S.colsV = 5; }   // 新增的風險指標欄，手機預設也隱藏
if (S.colsV === 5) { if (innerWidth < 600 && !S.hiddenCols.includes('lo52')) S.hiddenCols.push('lo52'); S.colsV = 6; }   // 新增的距52週低點欄，手機預設也隱藏
if (S.colsV === 6) { if (innerWidth < 600) ['nav', 'prem'].forEach(k => S.hiddenCols.includes(k) || S.hiddenCols.push(k)); S.colsV = 7; }   // 新增的淨值、折溢價欄，手機預設也隱藏
if (S.colsV === 7) { if (innerWidth < 600 && !S.hiddenCols.includes('mkt')) S.hiddenCols.push('mkt'); S.colsV = 8; }   // 新增的掛牌市場欄，手機預設也隱藏
if (S.colsV === 8) { if (!S.hiddenCols.includes('mkt')) S.hiddenCols.push('mkt'); S.colsV = 9; }   // 掛牌市場欄改為所有人預設不顯示（可用上方查詢條件篩選）
if (S.colsV === 9) { if (innerWidth < 600 && !S.hiddenCols.includes('volYtd')) S.hiddenCols.push('volYtd'); S.colsV = 10; }
if (S.colsV === 10) S.colsV = 11;   // （舊）「槓桿跟原型」選項已移除
if (S.colsV === 11) { if (innerWidth < 600 && !S.hiddenCols.includes('aum')) S.hiddenCols.push('aum'); S.colsV = 12; }
if (S.colsV === 12) { if (innerWidth < 600 && !S.hiddenCols.includes('sharpe')) S.hiddenCols.push('sharpe'); S.colsV = 13; }
if (S.colsV === 13) { if (!S.hiddenCols.includes('區類')) S.hiddenCols.push('區類'); S.colsV = 14; }
if (S.colsV === 14) { if (!S.hiddenCols.includes('市類')) S.hiddenCols.push('市類'); S.colsV = 15; }   // 新增的「掛牌市場＋類別」欄，所有人預設隱藏   // 新增的「區域＋類別」欄，所有人預設隱藏   // 新增的「近一年 Sharpe」欄，手機預設隱藏   // 新增的「規模」欄，手機預設隱藏   // 「槓桿跟原型」改為預設開：沒勾「反一／槓桿」就不顯示它們（之後尊重使用者自己的設定）   // 新增的「今年年化波動」欄，手機預設也隱藏
delete S.method;                    // 舊版欄位（當時預設再投入）
S.calc = S.calc || 'simple';        // 'simple' 股息不再投入（預設）| 'tr' 股息再投入
S.dec = S.dec === 2 ? 2 : 1;        // 小數位數，預設 1 位
S.view = S.view === 'recent' ? 'recent' : 'year';   // 'year' 各年度 | 'recent' 近期
S.cum = !!S.cum; S.ann = !!S.ann;    // 近期是否顯示近三年／近五年的累積、年化（預設不顯示，避免太寬）
S.showRef = Array.isArray(S.showRef) ? S.showRef.filter(k => REFS.includes(k)) : [];   // 參考項目（台積電、反一、VT）：勾選＝一律顯示（無視其他條件），沒勾＝一律隱藏（預設）
delete S.hideRef; delete S.follow;
S.proto = ['市值', '主題', '個股', '債券'].includes(S.proto) ? S.proto : '';   // 槓桿／反一的原型（類別欄的第二個類別）：空白＝不限
S.rank = ['off', 'all', 'view'].includes(S.rank) ? S.rank : 'all';   // 排名顏色的範圍：all 整份清單（預設）、view 目前篩選的結果、off 關閉
S.swap = !!S.swap;                   // 排名顏色紅綠對調（預設紅＝最高、綠＝最低；對調後綠＝最高、紅＝最低）
S.rf = Number.isFinite(S.rf) && S.rf >= 0 && S.rf <= 20 ? S.rf : 1.5;   // Sharpe 的無風險利率（年利率 %，預設 1.5）
S.issuer = !!S.issuer;                // 名稱是否顯示英文發行商（Vanguard、ProShares…），預設不顯示；滑鼠移上去仍顯示全名
S.tot = !!S.tot;                     // 各年度是否多一欄「期間總報酬」（所選年度範圍的累積，預設不顯示）
S.ytd = !!S.ytd;                     // 近期是否顯示「今年」（預設不顯示）
const needLong = () => S.view === 'recent' && (S.cum || S.ann);   // 要近五年的資料
const methodName = () => S.calc === 'simple' ? '股息不再投入' : '股息再投入';
// 報酬率年度範圍：起點～終點（年度），預設近三年（今年往前 2 年～今年）；舊版的 S.span（近 N 年）轉成起點／終點
if (!years.includes(S.yFrom) || !years.includes(S.yTo)) {
  S.yTo = years[0]; S.yFrom = years[Math.min(Math.max((S.span || 3) - 1, 0), years.length - 1)];
}
if (S.yFrom > S.yTo) [S.yFrom, S.yTo] = [S.yTo, S.yFrom];
delete S.span;
if (S.collapsed == null) S.collapsed = innerWidth < 600;   // 查詢選項區收合，手機預設收合
function load() { try { return JSON.parse(localStorage.getItem(PAGE.key)); } catch (e) { return null; } }
function save() { try { localStorage.setItem(PAGE.key, JSON.stringify(S)); } catch (e) {} }

const inView = c => c.ytot ? S.view === 'year' && S.tot : c.year ? S.view === 'year' && c.year >= S.yFrom && c.year <= S.yTo
  : c.period ? S.view === 'recent' && (!c.multi || S[c.multi]) : true;
const defaultSort = () => PAGE.sort || (S.view === 'recent' ? 'py1' : 'y' + S.yTo);
// 欄位順序：S.colOrder＝使用者調整後的順序（單位）；報酬率欄（各年度或近期）算一個單位，整組移動
const unitOf = c => c.year || c.period || c.ytot ? 'RET' : c.k;
const UNIT_NAME = {get RET() { return S.view === 'recent' ? '近期報酬率' : '各年度報酬率'; }};
function units() {
  const def = [...new Set(cols.map(unitOf))];
  const order = (S.colOrder || []).filter(u => def.includes(u));
  def.forEach((u, i) => {   // 新增的欄位（或新的年度）放在預設順序的前一個單位後面
    if (order.includes(u)) return;
    const prev = def.slice(0, i).reverse().find(p => order.includes(p));
    order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, u);
  });
  return order;
}
const orderedCols = () => { const us = units(); return [...cols].sort((a, b) => us.indexOf(unitOf(a)) - us.indexOf(unitOf(b))); };
const visCols = () => orderedCols().filter(c => inView(c) && !S.hiddenCols.includes(c.k));
const picked = () => new Set(S.picked);


// 報酬率頁 5/6：即時更新（Yahoo 日K、證交所即時報價與淨值）、現價與今年報酬重算、每分鐘輪詢
// ---- 即時更新：打開網頁時抓預設項目的最新價格，重算現價、漲跌與今年報酬率；歷年報酬率沿用排程資料 ----
const LIVE = {state:'loading', at:0, ok:0, fail:0, lastFail:false};
const nowTPE = () => fmtTs(Math.floor(Date.now() / 1000), 28800);
function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? '剛剛' : m < 60 ? `${m} 分鐘前` : `${Math.floor(m / 60)} 小時 ${m % 60} 分鐘前`;
}
// 表格下方：最後一次成功取得即時資料的時間（含幾分鐘前），抓不到時仍顯示上次成功的時間
function genText() {
  const sched = `排程更新於 ${DATA.updated}（台北時間）`;
  if (!LIVE.at) return LIVE.state === 'loading' ? `${sched}　即時價格載入中…` : `${sched}　即時價格無法取得，全部沿用排程資料`;
  // 各市場都已收盤：資料就是收盤價（時間見「資料時間」），不再顯示「幾分鐘前」
  const o = marketsOpen();
  if (!o.tw && !o.other) return `現價與報酬率為收盤資料　歷年報酬率${sched}` +
    (LIVE.fail ? `　${LIVE.fail} 檔即時更新失敗，沿用排程資料` : '');
  return `現價與報酬率更新於 ${fmtTs(Math.floor(LIVE.at / 1000), 28800).slice(11)}（${ago(LIVE.at)}）` +
    (LIVE.lastFail ? '，最近一次更新失敗' : '') + `　歷年報酬率${sched}` +
    (LIVE.fail ? `　${LIVE.fail} 檔即時更新失敗，沿用排程資料` : '');
}
function refreshGenText() {
  const el = document.querySelector('#t tfoot .gen');
  if (el) el.textContent = genText();
}

const isTW = r => /\.TWO?$/.test(r.symbol || '');
// 用即時報價補上／取代最後一根日K（同日：同比例調整還原價；新的一天：期間除息一併計入）
function patchPts(pts, divs, q) {
  const last = pts[pts.length - 1];
  if (q.day < last.day) return;
  if (q.day === last.day) { last.a *= q.price / last.c; last.c = q.price; return; }
  const div = divs.reduce((s, dv) => dv.day > last.day && dv.day <= q.day ? s + dv.v : s, 0);
  pts.push({y:+q.day.slice(0, 4), m:+q.day.slice(5, 7), day:q.day, c:q.price, a:last.a * (q.price + div) / last.c});
}
// 今年已除息：今年除息日已過的每股股息合計（與 build.py 相同）
const divYtd = (divs, lastDay) => divs.reduce((s, dv) => dv.y === years[0] && dv.day <= lastDay ? s + dv.v : s, 0);
// 由日K重算現價、漲跌、今年與近期報酬率
function computeLive(r, src, q) {
  const y = years[0], long = src.long;
  const pts = src.pts.map(p => ({...p})), divs = src.divs;
  if (q) patchPts(pts, divs, q);
  const cur = pts.filter(p => p.y === y), prev = pts.filter(p => p.y === y - 1);
  if (!cur.length || pts.length < 2) throw new Error('今年尚無資料');
  const end = cur[cur.length - 1], base = prev.length ? prev[prev.length - 1] : cur[0];
  const div = divs.reduce((s, dv) => dv.y === y && dv.day > base.day && dv.day <= end.day ? s + dv.v : s, 0);
  const ret = {v:(end.a / base.a - 1) * 100, s:((end.c + div) / base.c - 1) * 100};
  if (!prev.length) ret.partial = true;   // 今年上市
  r.returns = {...r.returns, [y]:ret};
  r.recent = {...r.recent, ...recentReturns(pts, divs, long ? undefined : ['w1', 'm1', 'm3', 'm6', 'y1'])};
  r.risk = {...r.risk, ...riskStats(pts, divs, long ? undefined : ['hi52', 'lo52', 'mdd1', 'vol', 'volYtd'])};   // 一般只抓近兩年，近三年回撤沿用排程
  r.divYtd = divYtd(divs, end.day);
  if (q) {
    r.price = q.price;
    r.chg = q.prev ? (q.price / q.prev - 1) * 100 : (q.price / pts[pts.length - 2].c - 1) * 100;
    mergeMarket({market:'台股', city:'台北', ts:q.ts, closed:q.closed, off:28800});
    r.mkt = '台股';
    r._final = q.closed ? q.day : '';   // 已是收盤價（記交易日）：收盤後不用再更新
  } else {
    r.price = src.meta.regularMarketPrice ?? end.c;
    r.chg = (r.price / pts[pts.length - 2].c - 1) * 100;
    const mt = marketTime(src.meta);
    r.mkt = mt.market;
    mergeMarket(mt);
  }
  r.date = end.day;
}
// 改用證交所歷史資料的標的（Yahoo 缺歷史）：以排程時的價格為基準，依即時價格等比例調整報酬率
function scaleTwse(r, q) {
  const b = r._base || (r._base = {price:r.price, date:r.date, returns:JSON.parse(JSON.stringify(r.returns || {})), recent:JSON.parse(JSON.stringify(r.recent || {})), risk:r.risk});
  if (!b.price || !q) return;
  const k = q.price / b.price, sc = x => x == null ? x : ((1 + x / 100) * k - 1) * 100;
  const adj = o => o && o.note == null ? {...o, v:sc(o.v), s:sc(o.s)} : o;
  const y = years[0];
  r.returns = {...b.returns, [y]:adj(b.returns[y])};
  r.recent = Object.fromEntries(Object.entries(b.recent).map(([k2, o]) => [k2, adj(o)]));
  if (b.risk) {   // 距 52 週高低點跟著現價等比例調整（超過高點＝0%、跌破低點＝0%）；回撤、波動度沿用排程
    const cl = (o, f) => o && o.note == null ? {v:f(sc(o.v)), s:f(sc(o.s))} : o;
    r.risk = {...b.risk, hi52:cl(b.risk.hi52, x => Math.min(0, x)), lo52:cl(b.risk.lo52, x => Math.max(0, x))};
  }
  r.price = q.price;
  r.chg = q.prev ? (q.price / q.prev - 1) * 100 : r.chg;
  r.date = q.day;
  r._final = q.closed ? q.day : '';
  mergeMarket({market:'台股', city:'台北', ts:q.ts, closed:q.closed, off:28800});
}
// 證交所指數：加權指數用證交所即時報價（代碼 t00，需新版資料代理）；
// 報酬指數有即時值就用，沒有就以加權指數漲跌估算（除息日當天會略低於實際）
const isSim = r => /^SIM:/i.test(r.Yahoo代號 || '');   // 模擬標的（排程用原型算出，沒有即時報價）
const isIdx = r => /^TWSE:/i.test(r.Yahoo代號 || '');
const IX0 = (({price, date}) => ({price, date}))(BASE.find(r => r.代碼 === 'IX0001') || {});   // 排程時的加權指數
function idxQuote(r, iq) {
  const t = iq.t00;
  if (r.代碼 === 'IX0001') return t;
  if (iq[r.代碼]) { r._est = false; return iq[r.代碼]; }
  const b = r._base || r;
  // 排程已有當天正式收盤值就不估算
  if (r.代碼 !== 'IR0001' || !t || !IX0.price || IX0.date !== b.date || b.date >= t.day) return null;
  const k = t.price / IX0.price, price = b.price * k;
  r._est = true;
  return {...t, price, prev:t.prev ? price * t.prev / t.price : null};
}
// 台股 ETF 淨值：證交所預估淨值（market.js），舊版資料代理沒有時沿用排程資料
async function navRefresh() {
  const navs = await MK.etfNav();
  for (const r of [...BASE, ...Object.values(customRows)]) if (isTW(r) && navs[r.代碼]) r.nav = navs[r.代碼];
}
async function idxRefresh(rows) {
  if (!rows.length) return 0;
  const iq = await MK.mis(['t00', 'IR0001']);   // 舊版資料代理不認得 t00，整批失敗就沿用排程資料
  let n = 0;
  for (const r of rows) { const q = idxQuote(r, iq); if (q) { scaleTwse(r, q); n++; } }
  return n;
}
async function liveQuote(r, long, q) {
  const y = years[0];
  // 起訖固定到「日」，讓 Worker 快取可以共用（約 5 分鐘）。
  // 一般從前年 12/15 起（涵蓋去年底與近一年）；近期模式要近五年，從六年前 12/15 起
  const p1 = Date.UTC(y - (long ? 11 : 2), 11, 15) / 1000, p2 = (Math.floor(Date.now() / 864e5) + 1) * 86400;
  const data = await WL.chart(r.symbol, `period1=${p1}&period2=${p2}&interval=1d&events=div%7Csplit`);
  if (!data) throw new Error('查無資料');
  const {meta, pts, divs} = parseChart(data, r.splits);
  r._live = {meta, pts, divs, long};   // 留著給每分鐘的台股即時報價重算
  computeLive(r, r._live, q);
}
// 完整更新：Yahoo 日K（全部）＋證交所即時報價（台股）
async function liveRefresh() {
  if (!await WL.proxy()) { LIVE.state = 'off'; return body(); }
  const long = needLong();
  // 台股收盤後已取得收盤價的不再重抓；證交所指數另外處理
  const twOpen = marketsOpen().tw, done = r => (isTW(r) || isIdx(r)) && r._final && !twOpen;
  const todo = BASE.filter(r => r.symbol && !r.error && !isIdx(r) && !isSim(r) && !done(r));
  const idx = BASE.filter(r => isIdx(r) && !r.error && !done(r));
  if (!todo.length && !idx.length) return refreshGenText();
  Object.assign(LIVE, {state:'loading', ok:0, fail:0});
  refreshGenText();
  LIVE.ok += await idxRefresh(idx);
  if (todo.some(isTW)) await navRefresh();
  const quotes = await MK.mis(todo.filter(isTW).map(r => r.代碼));
  let i = 0;
  const worker = async () => {   // 同時最多 8 個請求
    while (i < todo.length) {
      const r = todo[i++];
      if (r.src === 'twse') { quotes[r.代碼] ? (scaleTwse(r, quotes[r.代碼]), LIVE.ok++) : null; continue; }
      await liveQuote(r, long, quotes[r.代碼]).then(() => LIVE.ok++, () => LIVE.fail++);
    }
  };
  await Promise.all(Array.from({length:8}, worker));
  LIVE.state = 'done'; LIVE.long = long;
  LIVE.lastFail = !LIVE.ok;
  if (LIVE.ok) LIVE.at = Date.now();
  rebuildRows();
}
// 台股盤中每分鐘：只抓證交所即時報價（一兩個請求），用先前的日K重算
async function twTick() {
  const today = nowTPE().slice(0, 10).replace(/\//g, '-');   // 今天已收盤的不再抓
  const rows = BASE.filter(r => isTW(r) && (r._live || r.src === 'twse') && r._final !== today);
  const idx = BASE.filter(r => isIdx(r) && !r.error && r._final !== today);
  if (!rows.length && !idx.length) return;
  let n = await idxRefresh(idx);
  if (rows.length) await navRefresh();
  const quotes = rows.length ? await MK.mis(rows.map(r => r.代碼)) : {};
  for (const r of rows) {
    const q = quotes[r.代碼];
    if (!q) continue;
    try { r.src === 'twse' ? scaleTwse(r, q) : computeLive(r, r._live, q); n++; } catch (e) {}
  }
  LIVE.lastFail = !n;
  if (n) { LIVE.at = Date.now(); rebuildRows(); } else refreshGenText();
}
// 開盤時間自動更新（台北時間）：台股 9:00–13:35 每分鐘；美股、英股開盤時每 5 分鐘完整更新一次
function marketsOpen() {
  const d = new Date(Date.now() + 8 * 3600e3), wd = d.getUTCDay(), hm = d.getUTCHours() * 60 + d.getUTCMinutes();
  const tw = wd >= 1 && wd <= 5 && hm >= 540 && hm <= 815;
  const us = (wd >= 1 && wd <= 5 && hm >= 1290) || (wd >= 2 && wd <= 6 && hm <= 330);   // 約 21:30–05:30
  const uk = (wd >= 1 && wd <= 5 && hm >= 900) || (wd >= 2 && wd <= 6 && hm <= 30);     // 約 15:00–00:30
  return {tw, other:us || uk};
}
let tickN = 0;
setInterval(() => {
  refreshGenText();   // 更新「幾分鐘前」
  if (document.hidden || LIVE.state === 'loading' || LIVE.state === 'off') return;
  tickN++;
  const o = marketsOpen();
  if (o.other && tickN % 5 === 0) liveRefresh();
  else if (o.tw) twTick();
}, 60000);

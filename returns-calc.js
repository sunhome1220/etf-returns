// 報酬率頁 4/6：追蹤清單與市場時間輔助、近期報酬率、風險指標、Yahoo 日K解析、除息月份、自訂項目計算（與 build.py 對應，tests/fixtures/calc_cases.json 保證一致）
// ---- 個人追蹤清單（watchlist.js，與「我的追蹤清單」頁同步）----
WL.setProxy(PROXY); MK.setProxy(PROXY);
const BASE = DATA.rows;
const baseByCode = Object.fromEntries(BASE.map(r => [r.代碼, r]));
const amsg = (t, cls) => { const el = document.getElementById('amsg'); el.textContent = t; el.className = cls || ''; };

const pad = n => String(n).padStart(2, '0');
function fmtTs(ts, off) {
  const d = new Date((ts + off) * 1000);
  return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
function marketTime(meta) {  // 與 build.py market_time 相同：已收盤以收盤時間為準
  const tz = meta.exchangeTimezoneName || '';
  const [market, city] = meta.instrumentType === 'CURRENCY' ? ['外匯', '倫敦'] : WL.MK[tz] || [meta.fullExchangeName || tz, tz];
  const off = meta.gmtoffset || 0, rmt = meta.regularMarketTime;
  const reg = (meta.currentTradingPeriod || {}).regular;
  const now = Date.now() / 1000;
  if (!rmt || !reg) return {market, city, ts:rmt, closed:true, off};
  const open = reg.start <= now && now < reg.end;
  let ts = rmt;
  if (!open) {
    const tod = ((reg.end + off) % 86400 + 86400) % 86400;
    ts = Math.floor((rmt + off) / 86400) * 86400 + tod - off;
    if (ts > rmt + 43200) ts = rmt;
  }
  return {market, city, ts, closed:!open, off};
}
function marketTextOf(m) {
  let t = `${m.market} ${fmtTs(m.ts, m.off)} ${m.market === '加密貨幣' || m.market === '外匯' ? '24 小時' : m.closed ? '收盤' : '盤中'}`;   // 加密貨幣沒有收盤
  if (m.off !== 28800) t += `（${m.city}時間，台北 ${fmtTs(m.ts, 28800)}）`;
  return t;
}

function histGet() { try { return JSON.parse(localStorage.getItem('etf-hist')) || {}; } catch (e) { return {}; } }
function histSet(h) { try { localStorage.setItem('etf-hist', JSON.stringify(h)); } catch (e) {} }

// 近期報酬率（與 build.py recent_returns 相同）：以最新收盤日往回推日曆日，起點取該日或之前最後一個交易日收盤
const PERIOD_DEF = {w1:[0, 7], m1:[1, 0], m3:[3, 0], m6:[6, 0], y1:[12, 0], y2:[24, 0], y3:[36, 0], y5:[60, 0], y10:[120, 0]};
function recentReturns(pts, divs, keys = Object.keys(PERIOD_DEF)) {
  const end = pts[pts.length - 1], out = {};
  for (const k of keys) {
    const t = MK.periodTarget(end.day, ...PERIOD_DEF[k]);
    let start = null;
    for (const p of pts) { if (p.day > t) break; start = p; }
    if (!start) { out[k] = {note:'上市未滿'}; continue; }
    const div = divs.reduce((s, dv) => dv.day > start.day && dv.day <= end.day ? s + dv.v : s, 0);
    out[k] = {v:(end.a / start.a - 1) * 100, s:((end.c + div) / start.c - 1) * 100};
  }
  return out;
}
// 風險指標（與 build.py risk_stats 相同）：距 52 週高點、近一年／三年最大回撤、近一年年化波動度、今年（年初至今）年化波動度（%）
// 再投入用還原價；不再投入從 i 到 j 的跌幅＝（j 收盤＋i 之後的除息合計）÷ i 收盤 − 1；波動度兩種相同
const RISK_WIN = {hi52:12, lo52:12, mdd1:12, mdd3:36, vol:12, volYtd:0};   // volYtd：年初至今（起點是去年最後一個交易日），月數不用
function riskStats(pts, divs, keys = Object.keys(RISK_WIN)) {
  const end = pts[pts.length - 1], out = {}, cd = [];
  const ds = [...divs].sort((x, y) => x.day < y.day ? -1 : 1);
  let acc = 0, k = 0;
  for (const p of pts) {
    while (k < ds.length && ds[k].day <= p.day) { if (ds[k].day > pts[0].day) acc += ds[k].v; k++; }
    cd.push(acc);
  }
  const ddS = (i, j) => (pts[j].c + cd[j] - cd[i]) / pts[i].c - 1;
  for (const key of keys) {
    const t = key === 'volYtd' ? `${+end.day.slice(0, 4) - 1}-12-31` : MK.periodTarget(end.day, RISK_WIN[key], 0);
    let si = -1;
    for (let i = 0; i < pts.length && pts[i].day <= t; i++) si = i;
    if (si < 0) { out[key] = {note:'上市未滿'}; continue; }
    const n = pts.length - 1;
    if (key === 'vol' || key === 'volYtd') {
      const rs = [];
      for (let i = si + 1; i <= n; i++) rs.push(pts[i].a / pts[i - 1].a - 1);
      if (key === 'volYtd' && rs.length < 10) { out[key] = {note:'樣本不足'}; continue; }   // 年初才幾天，波動度不準（與 build.py 相同）
      const m = rs.reduce((s, x) => s + x, 0) / rs.length;
      // 年化：每年交易日數 252；每天都有價的（加密貨幣）用 365（與 build.py 相同）
      const perYear = rs.length / ((Date.parse(pts[n].day) - Date.parse(pts[si].day)) / 864e5 / 365.25) > 300 ? 365 : 252;
      const sd = Math.sqrt(rs.reduce((s, x) => s + (x - m) ** 2, 0) / (rs.length - 1) * perYear) * 100;
      out[key] = {v:sd, s:sd};
    } else if (key === 'hi52') {
      let hi = 0, ms = 0;
      for (let i = si; i <= n; i++) { hi = Math.max(hi, pts[i].a); ms = Math.min(ms, ddS(i, n)); }
      out[key] = {v:(pts[n].a / hi - 1) * 100, s:ms * 100};
    } else if (key === 'lo52') {   // 從近一年任一天到現在的漲幅取最大（＝離最低點多遠）
      let lo = Infinity, ms = -Infinity;
      for (let i = si; i <= n; i++) { lo = Math.min(lo, pts[i].a); ms = Math.max(ms, ddS(i, n)); }
      out[key] = {v:(pts[n].a / lo - 1) * 100, s:ms * 100};
    } else {
      let peak = 0, mv = 0, ms = 0;
      for (let j = si; j <= n; j++) {
        peak = Math.max(peak, pts[j].a); mv = Math.min(mv, pts[j].a / peak - 1);
        for (let i = si; i <= j; i++) ms = Math.min(ms, ddS(i, j));
      }
      out[key] = {v:mv * 100, s:ms * 100};
    }
  }
  return out;
}
// 解析 Yahoo 日K：補上漏掉的分割調整、缺的最後一根日K（與 build.py analyze 相同）
function parseChart(data) {
  const meta = data.meta, off = meta.gmtoffset ?? 28800;
  const q = data.indicators.quote[0].close, a = data.indicators.adjclose[0].adjclose;
  const pts = [];
  data.timestamp.forEach((t, i) => {
    if (q[i] == null || a[i] == null) return;
    const d = new Date((t + off) * 1000);
    pts.push({y:d.getUTCFullYear(), m:d.getUTCMonth() + 1, day:d.toISOString().slice(0, 10), c:q[i], a:a[i]});
  });
  const divs = Object.values((data.events || {}).dividends || {}).map(ev => {
    const d = new Date((ev.date + off) * 1000);
    return {y:d.getUTCFullYear(), day:d.toISOString().slice(0, 10), v:ev.amount};
  });
  if (!pts.length) return {meta, off, pts, divs};
  // Yahoo 漏掉的分割調整（收盤價與當時的配息金額同樣調整）
  // Yahoo 的分割事件：生效日前後的價格落差接近事件比例＝這段歷史沒被調整，就用事件的真實比例調整（與 build.py apply_splits 相同）
  const splits = Object.values((data.events || {}).splits || {}).filter(ev => ev.numerator && ev.denominator)
    .map(ev => ({day:new Date((ev.date + off) * 1000).toISOString().slice(0, 10), ratio:ev.numerator / ev.denominator})).sort((x, y) => x.day < y.day ? -1 : 1);
  const unadjusted = (r, ratio) => Math.abs(r / ratio - 1) < 0.3 && Math.abs(Math.log(r / ratio)) < Math.abs(Math.log(r));   // 比「沒變動」更接近事件比例
  // Yahoo 的事件日期有時和實際價格跳動差幾個交易日：在 ±10 個交易日內找落差最像分割的那天（與 build.py apply_splits 相同）
  const WIN = 10, jump = (k, col, ratio) => { const r = pts[k - 1][col] / pts[k][col]; return unadjusted(r, ratio) ? Math.abs(Math.log(r)) : 0; };
  const bestDay = (i0, col, ratio) => {
    let best = 0, bi = -1;
    for (let k = Math.max(1, i0 - WIN); k < Math.min(pts.length, i0 + WIN + 1); k++) { const v = jump(k, col, ratio); if (v > best) { best = v; bi = k; } }
    return bi;
  };
  for (const sp of splits) {
    let i0 = pts.findIndex(p => p.day >= sp.day);
    if (i0 < 0) continue;
    let i = bestDay(i0, 'a', sp.ratio);
    if (i > 0) for (let j = 0; j < i; j++) pts[j].a /= sp.ratio;
    i = bestDay(i0, 'c', sp.ratio);
    if (i > 0) {
      for (let j = 0; j < i; j++) pts[j].c /= sp.ratio;
      divs.forEach(dv => { if (dv.day < pts[i].day) dv.v /= sp.ratio; });
    }
  }
  // 事件沒涵蓋的落差才退回推算：分割當天常同時有漲跌（如 1 拆 8 又跌 10%，r≈8.9），取最接近的常見比例（與 build.py split_n 相同）
  const RATIOS = [2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 50, 100];
  const splitN = r => {
    if (!(r > 1.6 || r < 0.6)) return 0;
    const k = r > 1 ? r : 1 / r, n = RATIOS.reduce((b, x) => Math.abs(k / x - 1) < Math.abs(k / b - 1) ? x : b);
    return Math.abs(k / n - 1) < 0.12 ? (r > 1 ? n : 1 / n) : 0;
  };
  for (let i = pts.length - 1; i > 0; i--) {
    let n = splitN(pts[i - 1].a / pts[i].a);
    if (n) for (let j = 0; j < i; j++) pts[j].a /= n;
    n = splitN(pts[i - 1].c / pts[i].c);
    if (n) { for (let j = 0; j < i; j++) pts[j].c /= n; divs.forEach(dv => { if (dv.day < pts[i].day) dv.v /= n; }); }
  }
  // Yahoo 有時缺最後一根日K（例如除息日當天）：用最新成交價補上，期間除息一併計入還原價
  const rmt = meta.regularMarketTime, lastPx = meta.regularMarketPrice;
  if (rmt && lastPx) {
    const dn = new Date((rmt + off) * 1000), dayNow = dn.toISOString().slice(0, 10), lp = pts[pts.length - 1];
    if (dayNow > lp.day) {
      const div = Object.values((data.events || {}).dividends || {}).reduce((s, ev) => {
        const dd = new Date((ev.date + off) * 1000).toISOString().slice(0, 10);
        return dd > lp.day && dd <= dayNow ? s + ev.amount : s;
      }, 0);
      pts.push({y:dn.getUTCFullYear(), m:dn.getUTCMonth() + 1, day:dayNow, c:lastPx, a:lp.a * (lastPx + div) / lp.c});
    }
  }
  return {meta, off, pts, divs};
}

// 近一年的除息日 → 「每月」或月份清單（與 build.py div_months 相同）。
// young＝上市未滿一年：依間隔推算（約 1 個月＝每月；固定 3／6 個月＝季配／半年配，補齊整年的月份）
function divMonths(days, young) {
  const months = [...new Set(days.map(d => +d.slice(5, 7)))].sort((a, b) => a - b);
  if (months.length >= 9) return '每月';
  const idx = [...new Set(days.map(d => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1))].sort((a, b) => a - b);
  if (young && idx.length >= 2) {
    const gaps = new Set(idx.slice(1).map((v, i) => v - idx[i])), span = idx[idx.length - 1] - idx[0] + 1;
    if (idx.length >= 3 && Math.max(...gaps) <= 2 && idx.length >= span * 0.75) return '每月';
    const step = idx[1] - idx[0];
    if (gaps.size === 1 && (step === 3 || step === 6))
      return [...new Set(Array.from({length:12 / step}, (_, k) => (idx[0] + k * step) % 12 + 1))].sort((a, b) => a - b).join(',');
  }
  return months.length ? months.join(',') : '無';
}
// 與 build.py analyze 相同的計算
async function analyzeJS(it) {
  // 已結束年度的報酬率記在瀏覽器（etf-hist），有缺的年度才抓長期資料
  const key = it.代碼 + (it.Yahoo代號 ? '|' + it.Yahoo代號 : '');
  const cached = histGet()[key] || {}, done = cached.returns || {};
  // 舊記錄沒有「股息不再投入」報酬率（s）的年度也要重算
  const missing = years.slice(1).filter(y => !done[y] || (done[y].v != null && done[y].s == null));
  const recent = Math.floor(Date.now() / 1000) - (5 * 366 + 20) * 86400;   // 近期報酬率最長五年
  const p1 = missing.length ? Math.min(Math.floor(new Date(Math.min(...missing) - 1, 11, 1) / 1000), recent) : recent;
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  let data = null, sym = null;
  for (const s of WL.symbolsFor(it)) {
    data = await WL.chart(s, `period1=${p1}&period2=${p2}&interval=1d&events=div%7Csplit`).catch(() => null);
    if (data) { sym = s; break; }
  }
  const out = {...it, custom:true};
  if (!data) return {...out, error:'查無資料'};
  const {meta, off, pts, divs} = parseChart(data);
  if (!pts.length) return {...out, error:'查無資料'};
  const mt = marketTime(meta);
  out.symbol = sym;
  out._m = mt;
  if (meta.firstTradeDate) out.since = new Date((meta.firstTradeDate + (meta.gmtoffset ?? 28800)) * 1000).toISOString().slice(0, 10);
  out.mkt = mt.market;
  out.price = meta.regularMarketPrice ?? pts[pts.length - 1].c;
  const prev = await WL.chart(sym, 'range=1d&interval=1d').then(d => d && d.meta.chartPreviousClose).catch(() => null);
  out.chg = prev ? (out.price / prev - 1) * 100 : null;
  out.date = pts[pts.length - 1].day;
  const first = pts[0];
  let listed, frm;
  if (!cached.returns || (missing.length && Math.min(...missing) < (cached.from ?? 9999))) {
    listed = first.day > `${years[years.length - 1] - 1}-12-31` ? first : null;
    frm = years[years.length - 1];
  } else {
    listed = cached.listed ? {day:cached.listed, y:+cached.listed.slice(0, 4), m:+cached.listed.slice(5, 7)} : null;
    frm = cached.from;
  }
  out.listed = listed ? listed.day : null;
  const lastAdj = y => { let v = null; for (const p of pts) if (p.y === y) v = p.a; return v; };
  const lastClose = y => { let v = null; for (const p of pts) if (p.y === y) v = p.c; return v; };
  const lastDay = pts[pts.length - 1].day;
  const divSum = y => divs.reduce((s, dv) => dv.y === y && dv.day > first.day && dv.day <= lastDay ? s + dv.v : s, 0);
  const fresh = {};
  out.returns = fresh;
  for (const y of [years[0], ...missing]) {
    const end = lastAdj(y), prv = lastAdj(y - 1);
    if (end == null) {
      if (listed && listed.y === y + 1) out.returns[y] = {note:`${listed.y}年成立`};
      else if (listed && listed.y > y) out.returns[y] = {note:'尚未成立'};
      continue;
    }
    out.returns[y] = prv == null ? {v:(end / first.a - 1) * 100, partial:true} : {v:(end / prv - 1) * 100};
    out.returns[y].s = ((lastClose(y) + divSum(y)) / (prv == null ? first.c : lastClose(y - 1)) - 1) * 100;
  }
  out.returns = {};
  for (const y of years) { const v = fresh[y] || done[y]; if (v) out.returns[y] = v; }
  // 只記錄已結束、且資料已跨到下一年的年度；寫入前重新讀取，避免多檔同時載入互相覆蓋
  const settled = Object.fromEntries(Object.entries(fresh).filter(([y]) => +y < years[0] && out.date > `${y}-12-31`));
  out.recent = recentReturns(pts, divs);
  out.risk = riskStats(pts, divs);
  out.divYtd = divYtd(divs, lastDay);
  const H = histGet();
  H[key] = {listed:out.listed, from:frm, returns:{...done, ...settled}};
  histSet(H);
  if (!it.除息) {
    const cutoff = new Date(new Date(out.date) - 380 * 864e5).toISOString().slice(0, 10);
    out.除息 = divMonths(divs.filter(dv => dv.day >= cutoff).map(dv => dv.day), first.day > cutoff);
  }
  return out;
}

function mergeMarket(m) {
  if (!m || !m.ts) return;
  DATA.markets = DATA.markets || {};
  const cur = DATA.markets[m.market];
  if (!cur || m.ts >= cur.ts) DATA.markets[m.market] = {ts:m.ts, text:marketTextOf(m)};
}


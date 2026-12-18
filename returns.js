// 報酬率頁 6/6：自訂追蹤清單、各查詢選項的事件接線、啟動與回到前景更新
const customRows = {};   // 代碼 → 計算好的自訂項目
// 依個人清單組出表格資料：預設項目用預先算好的資料，自訂項目用瀏覽器算的資料
function rebuildRows() {
  if (!PAGE.custom) { DATA.rows = [...BASE]; render(); return; }   // 固定清單的頁面（如 VT 前 10 大）不套用「我的追蹤清單」
  DATA.rows = WL.items(BASE).map(it => {
    const src = it.source === 'default' ? baseByCode[it.代碼] : customRows[it.代碼];
    const row = src ? {...src} : {...it, custom:true, error:'載入中…'};
    return Object.assign(row, {名稱:it.名稱, 區:it.區, 類:it.類});
  });
  const n = WL.state().removed.length, rs = document.getElementById('restore');
  rs.style.display = n ? '' : 'none';
  rs.textContent = `還原已移除（${n}）`;
  render();
}
// 計算尚未載入的自訂項目
async function loadCustom() {
  rebuildRows();
  const todo = WL.items(BASE).filter(it => it.source === 'custom' && !customRows[it.代碼]);
  if (!todo.length) return;
  if (!await WL.proxy()) return amsg('尚未設定資料代理，自訂代碼無法載入', 'bad');
  amsg(`載入自訂代碼 ${todo.length} 檔…`);
  await Promise.all(todo.map(async it => {
    const r = await analyzeJS(it).catch(() => ({...it, custom:true, error:'查無資料'}));
    mergeMarket(r._m); delete r._m;
    customRows[it.代碼] = r;
  }));
  rebuildRows();
  amsg('');
}
if (PAGE.custom) WL.onChange(loadCustom);   // 「我的追蹤清單」頁修改後即時同步

document.getElementById('restore').onclick = () => { WL.restoreAll(); rebuildRows(); amsg('已還原預設清單', 'ok'); };
document.querySelector('#t tbody').addEventListener('click', e => {
  const code = e.target.dataset.rm; if (!code || !PAGE.custom) return;
  const r = DATA.rows.find(x => x.代碼 === code);
  if (!confirm(`從你的清單移除 ${code} ${r ? r.名稱 : ''}？`)) return;
  WL.remove(code);
  S.picked = S.picked.filter(x => x !== code);
  rebuildRows(); amsg(`已移除 ${code}`, 'ok');
});

// 年度範圍：兩個下拉選單（選項＝資料有的年度，新到舊）；起點晚於終點時，另一個跟著拉齊
const yFromEl = document.getElementById('yFrom'), yToEl = document.getElementById('yTo');
yFromEl.innerHTML = yToEl.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
yFromEl.value = S.yFrom; yToEl.value = S.yTo;
yFromEl.addEventListener('change', () => { S.yFrom = +yFromEl.value; if (S.yFrom > S.yTo) S.yTo = S.yFrom; render(); });
yToEl.addEventListener('change', () => { S.yTo = +yToEl.value; if (S.yTo < S.yFrom) S.yFrom = S.yTo; render(); });
const methodEl = document.getElementById('method');
methodEl.value = S.calc;
methodEl.addEventListener('change', () => { S.calc = methodEl.value; render(); });
const viewEl = document.getElementById('view');
viewEl.value = S.view;
viewEl.addEventListener('change', () => {
  S.view = viewEl.value; render();
  if (needLong() && LIVE.state === 'done' && !LIVE.long) liveRefresh();   // 近三年、近五年需要較長的資料
});
const rfEl = document.getElementById('optRf');   // Sharpe 無風險利率
rfEl.value = S.rf;
rfEl.addEventListener('change', () => { const v = parseFloat(rfEl.value); S.rf = Number.isFinite(v) && v >= 0 && v <= 20 ? v : 1.5; rfEl.value = S.rf; render(); });
const issuerEl = document.getElementById('optIssuer');
issuerEl.checked = S.issuer;
issuerEl.addEventListener('change', () => { S.issuer = issuerEl.checked; render(); });
const protoEl = document.getElementById('optProto');   // 槓桿／反一原型
if (!PAGE.custom) protoEl.style.display = 'none';
protoEl.value = S.proto;
protoEl.addEventListener('change', () => { S.proto = protoEl.value; render(); });
const refBox = document.getElementById('refBox');   // 參考項目：台積電、反一、VT 顯示／隱藏
if (!PAGE.custom) refBox.style.display = 'none';
refBox.querySelectorAll('input').forEach(b => {
  b.checked = S.showRef.includes(b.dataset.ref);
  b.addEventListener('change', () => { S.showRef = [...refBox.querySelectorAll('input')].filter(x => x.checked).map(x => x.dataset.ref); render(); });
});
const rankEl = document.getElementById('rankMode'), swapEl = document.getElementById('optSwap');   // 排名顏色：範圍（整份清單／目前篩選／關閉）與紅綠對調
rankEl.value = S.rank; swapEl.checked = S.swap;
rankEl.addEventListener('change', () => { S.rank = rankEl.value; render(); });
swapEl.addEventListener('change', () => { S.swap = swapEl.checked; render(); });
const cumEl = document.getElementById('optCum'), annEl = document.getElementById('optAnn'), ytdEl = document.getElementById('optYtd'), totEl = document.getElementById('optTot');
cumEl.checked = S.cum; annEl.checked = S.ann; ytdEl.checked = S.ytd; totEl.checked = S.tot;
[cumEl, annEl, ytdEl, totEl].forEach(el => el.addEventListener('change', () => {
  S.cum = cumEl.checked; S.ann = annEl.checked; S.ytd = ytdEl.checked; S.tot = totEl.checked; render();
  if (needLong() && LIVE.state === 'done' && !LIVE.long) liveRefresh();
}));
const decEl = document.getElementById('dec');
decEl.value = S.dec;
decEl.addEventListener('change', () => {
  S.dec = +decEl.value;
  // 數字欄勾選的值是依顯示文字比對，位數改變後失效，只保留最小／最大值條件
  for (const [k, f] of Object.entries(S.filters)) if (colByKey[k] && colByKey[k].num) delete f.vals;
  render();
});
document.addEventListener('click', closePop);
document.getElementById('q').addEventListener('input', body);
// 查詢選項的成立年度：寫入表頭「成立年度」欄的 ≥／≤ 篩選（兩處同步）
for (const [id, k] of [['sinceMin', 'min'], ['sinceMax', 'max']]) document.getElementById(id).addEventListener('input', e => {
  const v = e.target.value.trim(), f = {...(S.filters.since || {})};
  if (v === '' || isNaN(+v)) delete f[k]; else f[k] = +v;
  if (Object.keys(f).length) S.filters.since = f; else delete S.filters.since;
  render();
});
document.getElementById('mktf').addEventListener('change', () => {
  const boxes = [...document.querySelectorAll('#mktf input')], on = boxes.filter(b => b.checked).map(b => b.value);
  if (on.length === boxes.length) delete S.filters.mkt; else S.filters.mkt = {vals:on};
  render();
});
if (PAGE.custom) loadCustom();
else {   // 固定清單的頁面：沒有新增代碼／還原；顯示名單說明
  document.body.classList.add('fixed');   // 不顯示每列的「✕」（會動到「我的追蹤清單」）
  const pn = document.getElementById('pnote');
  if (DATA.note) { pn.textContent = `${DATA.note.text}　名單日期 ${DATA.note.asOf}，來源：${DATA.note.source}。`; pn.style.display = ''; }
  rebuildRows();
}
liveRefresh();
// 手機 App 常放在背景：回到前景時若已超過 10 分鐘，重新抓最新價格
let hiddenSince = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenSince = Date.now();
  else if (hiddenSince && Date.now() - hiddenSince > 600000 && LIVE.state !== 'loading') liveRefresh();
});

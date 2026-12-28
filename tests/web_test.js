// 網頁冒煙測試（不連網：資料代理的請求一律回 500，只用頁面內的排程資料）。
// 執行：node tests/web_test.js（需要 playwright；會自己在 8799 埠起本機伺服器）
// 檢查各頁載入沒有錯誤、Python 與瀏覽器的計算一致（fixtures/calc_cases.json）、多類別篩選、全選、主動型比較名單。
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..'), PORT = 8799, BASE = `http://localhost:${PORT}/`;
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'calc_cases.json'), 'utf8'));
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed++; };

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT)], {cwd:ROOT, stdio:'ignore'});
  await new Promise(r => setTimeout(r, 1000));
  const browser = await chromium.launch({args:['--no-sandbox']});
  try {
    const ctx = await browser.newContext({viewport:{width:1400, height:900}, serviceWorkers:'block'});
    await ctx.route(/\/(chart|mis|twname)\/|\/etfnav/, r => r.fulfill({status:500, body:'offline'}));
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));

    // ---- 報酬率頁 ----
    await page.goto(BASE + 'returns.html');
    await page.waitForFunction(() => typeof LIVE !== 'undefined' && LIVE.state !== 'loading', null, {timeout:20000});
    const nRows = await page.evaluate(() => DATA.rows.length);
    const nRef = await page.evaluate(() => DATA.rows.filter(r => REFS.some(k => isRef(r, k))).length);
    check(await page.$$eval('#t tbody tr', a => a.length) === nRows - nRef && nRef > 0, `報酬率頁預設不顯示參考項目（台積電、反一、VT）：${nRows} 檔中顯示 ${nRows - nRef} 檔`);
    await page.evaluate(() => { S.showRef = [...REFS]; document.querySelectorAll('#refBox input').forEach(b => b.checked = true); render(); });   // 之後的測試以全部顯示為基準
    check(await page.$$eval('#t tbody tr', a => a.length) === nRows, `勾選全部參考項目後顯示全部 ${nRows} 檔`);
    // 期間總報酬欄：預設不顯示；勾選後＝所選年度範圍各年度報酬率連乘
    const hd = () => page.$$eval('#t thead tr.cols th', a => a.map(t => t.textContent.replace(/[⇅▼▲▾]/g, '').trim()));
    check(!(await hd()).includes('期間總報酬'), '期間總報酬欄預設不顯示');
    await page.check('#optTot');
    const tot = await page.$$eval('#t tbody tr', trs => {
      const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, ''));
      const ti = hs.indexOf('期間總報酬'), yi = hs.map((h, i) => /^\d{4}$/.test(h) ? i : -1).filter(i => i >= 0);
      const num = td => /^-?\d+(\.\d+)?%$/.test(td.textContent.trim()) ? parseFloat(td.textContent) : null;
      let checked = 0, bad = 0;
      for (const tr of trs) {
        const tds = [...tr.children], ys = yi.map(i => num(tds[i])).filter(v => v != null), t = num(tds[ti]);
        if (!ys.length || t == null) continue;
        checked++;
        const want = (ys.reduce((p, x) => p * (1 + x / 100), 1) - 1) * 100;
        if (Math.abs(want - t) > 0.4) bad++;
      }
      return {ti, nYears: yi.length, checked, bad};
    });
    check(tot.ti > 0 && tot.checked > 50 && tot.bad === 0, `勾選期間總報酬：欄位出現，${tot.checked} 檔數值＝各年度連乘（${tot.nYears} 個年度）`);
    await page.uncheck('#optTot');
    const chips = await page.$$eval('#t tbody td .chip', a => a.map(e => e.textContent));
    const nGlobal = await page.evaluate(() => DATA.rows.filter(r => r.區 === '全球').length);
    const jp = await page.$$eval('#t tbody td.r-日本', a => a.length);
    const regionColors = await page.evaluate(() => Object.fromEntries(['美國', '日本', '韓國', '陸港', '歐洲', '印度'].map(k => { const td = document.querySelector('#t tbody td.r-' + k); return [k, td ? getComputedStyle(td).color : null]; })));
    check(Object.values(regionColors).every(Boolean) && new Set(Object.values(regionColors)).size === 6, `區域文字色：美國、日本、韓國、陸港、歐洲、印度各不相同（${Object.entries(regionColors).map(([k, v]) => k + v.replace('rgb', '')).join('、')}）`);
    // 年化波動度：整份清單最高 1/5 紅（粗體），最低的不標色；篩選後門檻不變
    const volInfo = () => page.$$eval('#t tbody tr', trs => {
      const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')), vi = hs.indexOf('近一年年化波動');
      return trs.map(tr => { const td = tr.cells[vi], x = parseFloat(td.textContent); return {v: /%$/.test(td.textContent) ? x : null, cls: td.className, color: getComputedStyle(td).color, w: getComputedStyle(td).fontWeight, code: tr.cells[hs.indexOf('代碼')].textContent}; });
    });
    const vol = await volInfo(), withV = vol.filter(r => r.v != null), hiRows = vol.filter(r => r.cls.includes('vol-hi'));
    const share = n => Math.abs(n - withV.length * 0.2) <= 2;
    check(share(hiRows.length) && !vol.some(r => r.cls.includes('vol-lo')), `波動度最高 1/5 紅（${hiRows.length} 檔）、最低的不標色，共 ${withV.length} 檔有數值`);
    check(hiRows.every(r => r.color === 'rgb(229, 57, 53)' && +r.w >= 600), '波動度紅色粗體的顏色正確');
    await page.fill('#q', hiRows[0].code); await page.waitForTimeout(200);
    const after = await volInfo();
    check(after.length >= 1 && after.every(r => r.code !== hiRows[0].code || r.cls.includes('vol-hi')), '搜尋篩選後，波動度的顏色門檻不變');
    await page.fill('#q', ''); await page.waitForTimeout(200);
    const cht = await page.$$eval('#t tbody tr', trs => { const tr = trs.find(t => t.cells[5] && t.cells[5].textContent.trim() === '2412'); const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')); const ci = hs.indexOf('代碼'); const row = trs.find(t => t.cells[ci] && t.cells[ci].textContent.trim() === '2412'); return row ? [getComputedStyle(row.cells[ci]).backgroundColor, getComputedStyle(row.cells[hs.indexOf('名稱')]).backgroundColor] : null; });
    check(cht && cht.every(c => c === 'rgb(255, 255, 255)' || c === 'rgb(245, 245, 245)'), `中華電（個股）那一列沒有綠色底（代碼、名稱格底色 ${cht && cht.join('、')}）`);
    check((await page.$eval('.explain', e => e.textContent)).includes('只有正報酬才標紅、負報酬才標綠'), '說明區有排名顏色的正負規則');
    // 類別「個股」：個股-科、個股-穩合併；舊名稱（已存的篩選、自訂項目）自動對應
    const tagInfo = await page.evaluate(() => ({
      old: DATA.rows.filter(r => /個股-/.test(r.類)).length,
      stock: DATA.rows.filter(r => tagsOf(r)[0] === '個股').length,
      mapped: [tagsOf({類: '個股-科'}), tagsOf({類: '個股-穩、高息'}), tagsOf({類: '指數'})].map(x => x.join('、')),
      color: (() => { const el = document.querySelector('#t tbody .t-個股'); return el ? getComputedStyle(el).color + '|' + getComputedStyle(el).fontWeight : null; })()}));
    check(tagInfo.old === 0 && tagInfo.stock >= 7 && tagInfo.mapped.join('／') === '個股／個股、高息／市值' && tagInfo.color === 'rgb(109, 76, 65)|600', `類別「個股」：${tagInfo.stock} 檔，無舊名稱；舊名稱對應 ${tagInfo.mapped.join('／')}`);
    {   // 瀏覽器裡已存的舊類別篩選會轉成「個股」
      const old2 = await browser.newContext({viewport:{width:1400, height:900}, serviceWorkers:'block'});
      await old2.route(/\/(chart|mis|twname)\/|\/etfnav/, r => r.fulfill({status:500, body:'offline'}));
      await old2.addInitScript(() => { try { if (!localStorage.getItem('etf-state')) localStorage.setItem('etf-state', JSON.stringify({filters: {'類': {vals: ['個股-科', '個股-穩']}}})); } catch (e) {} });
      const op2 = await old2.newPage(); await op2.goto(BASE + 'returns.html');
      await op2.waitForFunction(() => typeof LIVE !== 'undefined' && LIVE.state !== 'loading', null, {timeout:20000});
      const f = await op2.evaluate(() => [S.filters.類.vals.join('、'), document.querySelectorAll('#t tbody tr').length]);
      check(f[0] === '個股' && f[1] >= 7, `舊的類別篩選（個股-科、個股-穩）轉成「個股」：${f[0]}，顯示 ${f[1]} 檔`);
      await old2.close();
    }
    // 匯出圖片的文字折行：依標點斷行、避頭尾、段落分行，不硬切詞
    const wrapRes = await page.evaluate(() => {
      const m = s => [...s].length * 10, W = TableImage.wrapText;
      const text = '算法：股息再投入＝該年最後還原收盤價 ÷ 前一年最後還原收盤價 − 1；假設股息於除息日以當日價格買回（同報酬指數，實際入帳會晚數週）。今年為年初至今；斜體＝上市當年，從上市首日收盤起算。';
      const lines = W(text, 400, m), narrow = W(text, 130, m), sub0 = W('各年度報酬率（2023～2026）・股息再投入・資料日期 2026/12/03', 330, m);
      const bad = ls => ls.filter(l => '，。；：、！？）」』'.includes(l[0]) || '（「『'.includes(l[l.length - 1])).length;
      return {lines, narrow, joined: lines.join('') === text.replace(/ +$/g, ''), badWide: bad(lines), badNarrow: bad(narrow),
        endPunct: lines.slice(0, -1).every(l => '，。；：、！？）」』　・＝'.includes(l[l.length - 1])),
        noOrphan: lines[0].length > 6 && !sub0.some(l => l.endsWith('・')),
        noSplit: W('資料時間　美股 2026/12/02 16:00 收盤（紐約時間，台北 2026/12/03 05:00）　算式 a ÷ b − 1', 330, m).every(l => !/(^|[^\d])\d{2}:\d{2}/.test(l) || /\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}/.test(l) || !l.includes('2026/12/03')),
        para: W('甲乙\n丙', 100, m), longTok: W('a'.repeat(30), 100, m), noEllipsis: !lines.concat(narrow).some(l => l.includes('…')),
        sub: W('各年度報酬率（2023～2026）・股息再投入・資料日期 2026/12/03・篩選：成立年度 ≥ 2010、類別（任一符合）：市值、債券、主題', 400, m)};
    });
    check(wrapRes.joined && wrapRes.badWide === 0 && wrapRes.badNarrow === 0 && wrapRes.endPunct && wrapRes.para.join('|') === '甲乙|丙' && wrapRes.longTok.length === 3 && wrapRes.longTok.every(s => s.length <= 10)
      && wrapRes.noEllipsis && wrapRes.noSplit && wrapRes.noOrphan && wrapRes.sub.length >= 2 && wrapRes.sub.every(l => [...l].length <= 40), `匯出圖片文字折行：依標點斷行（${wrapRes.lines.length} 行）、避頭尾、段落分行、副標題折成 ${wrapRes.sub.length} 行不截斷`);
    // 框線：每格只畫右邊與下邊（最左欄補左邊），粗細一致；固定的名稱欄只有往右捲動時才有陰影
    const grid = await page.evaluate(async () => {
      const tb = document.querySelector('#t'), wrap = tb.parentElement, tr = tb.tBodies[0].rows[1], cs = el => getComputedStyle(el);
      const rights = [...tr.cells].map(td => cs(td).borderRightWidth), bottoms = [...tr.cells].map(td => cs(td).borderBottomWidth), tops = [...tr.cells].map(td => cs(td).borderTopWidth);
      const stk = tr.querySelector('td.stk');
      wrap.scrollLeft = 0; wrap.dispatchEvent(new Event('scroll')); const still = cs(stk).boxShadow;
      wrap.scrollLeft = 40; wrap.dispatchEvent(new Event('scroll')); const moved = cs(stk).boxShadow; const hs = wrap.classList.contains('hs');
      wrap.scrollLeft = 0; wrap.dispatchEvent(new Event('scroll'));
      return {collapse: cs(tb).borderCollapse, rights: [...new Set(rights)], bottoms: [...new Set(bottoms)], tops: [...new Set(tops)], left: cs(tr.cells[0]).borderLeftWidth, still, moved, hs, canScroll: wrap.scrollWidth > wrap.clientWidth};
    });
    check(grid.collapse === 'separate' && grid.rights.join() === '1px' && grid.bottoms.join() === '1px' && grid.tops.join() === '0px' && grid.left === '1px' && grid.still === 'none' && (!grid.canScroll || (grid.hs && grid.moved !== 'none')),
      `框線一致（每格右、下各 1px，最左欄補左）；名稱欄陰影只在往右捲動時出現（靜止：${grid.still}）`);
    // 匯出圖片的主標題依區域、類別篩選自動組
    const titles = await page.evaluate(() => {
      const run = (reg, cat, and, q = '') => { S.filters = {}; if (reg) S.filters['區'] = {vals: reg}; if (cat) S.filters['類'] = {vals: cat, and}; document.getElementById('q').value = q; const t = exportTitle(); S.filters = {}; document.getElementById('q').value = ''; return t; };
      return [run(), run(null, ['槓桿']), run(['美國'], ['債券']), run(null, ['市值', '債券']), run(null, ['個股']), run(['日本']), run(null, ['主動', '高息'], true), run(null, null, false, '輝達'),
        run(['台灣', '美國'], ['市值', '債券']), run(null, ['個股', '槓桿']), run(null, ['加密貨幣', '報酬指數', '加權指數'])];
    });
    check(JSON.stringify(titles) === JSON.stringify(['ETF 含息報酬率', '槓桿型 ETF 含息報酬率', '美國債券型 ETF 含息報酬率', '市值、債券 ETF 含息報酬率', '個股 含息報酬率', '日本 ETF 含息報酬率', '主動＋高息 ETF 含息報酬率', '「輝達」含息報酬率', '自訂篩選 ETF 含息報酬率', '個股、槓桿 含息報酬率', '自訂篩選 ETF 含息報酬率']),
      `匯出圖片主標題依篩選自動組：${titles.join('／')}`);
    // 類別欄只顯示第一個類別（完整類別在 title），資料與篩選不變
    const catCells = await page.evaluate(() => {
      const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')), ci = hs.indexOf('類別'), ki = hs.indexOf('代碼');
      const byCode = Object.fromEntries(DATA.rows.map(r => [r.代碼, r]));
      let bad = 0, multi = 0, n = 0;
      for (const tr of document.querySelectorAll('#t tbody tr')) {
        const td = tr.cells[ci], r = byCode[tr.cells[ki].textContent.trim()], ts = tagsOf(r);
        n++;
        if (td.querySelectorAll('[class*="t-"]').length !== 1 || td.textContent.trim() !== ts[0] || td.textContent.includes('、')) bad++;
        if (ts.length > 1) { multi++; if (td.title !== ts.join('、')) bad++; }
      }
      return {n, bad, multi, tmf: (() => { const r = byCode.TMF; return tagsOf(r).join('、'); })()};
    });
    check(catCells.bad === 0 && catCells.multi >= 20 && catCells.tmf === '槓桿、債券', `類別欄只顯示第一個類別（${catCells.n} 列，其中 ${catCells.multi} 列有多個類別，title 為完整類別；TMF 的資料仍是「${catCells.tmf}」）`);
    // 槓桿跟原型（選項，預設開）：類別篩選時，槓桿／反一要連原型一起勾才顯示
    const sh = await page.evaluate(() => {   // 近一年 Sharpe ＝ 近一年報酬 ÷ 近一年年化波動（無風險利率 0）
      const c = colByKey.sharpe, r = DATA.rows.find(r => r.recent && r.recent.y1 && r.recent.y1.s != null && r.risk && r.risk.vol && r.risk.vol.v > 0);
      const out = {}; for (const calc of ['simple', 'tr']) { S.calc = calc; out[calc] = [c.get(r).sort, ((calc === 'tr' ? r.recent.y1.v : r.recent.y1.s) - S.rf) / r.risk.vol.v]; }
      S.calc = 'simple'; S.rf = 0; const z = c.get(r).sort, zz = r.recent.y1.s / r.risk.vol.v; S.rf = 1.5;
      return {out, has:!!c, zero:Math.abs(z - zz) < 1e-9, def:S.rf === 1.5};
    });
    check(sh.has && sh.zero && sh.def && sh.out.simple[0] != null && Math.abs(sh.out.simple[0] - sh.out.simple[1]) < 1e-9 && Math.abs(sh.out.tr[0] - sh.out.tr[1]) < 1e-9, '近一年 Sharpe ＝ 近一年報酬 ÷ 近一年年化波動（再投入／不再投入各自）');
    // 以下的篩選測試先把參考項目（台積電、反一、VT）設為隱藏，預期的檔數也不含它們（勾選時它們一律顯示，見前面的參考項目測試）
    await page.evaluate(() => { window.NR = () => DATA.rows.filter(r => !REFS.some(k => isRef(r, k))); S.showRef = []; document.querySelectorAll('#refBox input').forEach(b => b.checked = false); render(); });
    // 區域＋類別欄：預設隱藏、顯示時在最前面，可用欄名篩選特定組合
    const rc = await page.evaluate(() => {
      const hid = S.hiddenCols.includes('區類'), saved = S.hiddenCols.slice();
      S.hiddenCols = S.hiddenCols.filter(k => k !== '區類'); render();
      const first = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')).filter(t => t)[0];
      const r = NR().find(r => r.區 === '美國' && tagsOf(r)[0] === '市值'), t = colByKey['區類'].get(r).text;
      S.filters['區類'] = {vals:[t]}; render(); const n = document.querySelectorAll('#t tbody tr').length;
      const want = NR().filter(x => colByKey['區類'].get(x).text === t).length;
      delete S.filters['區類']; S.hiddenCols = saved; render();
      return {hid, first, t, n, want};
    });
    const mc = await page.evaluate(() => {   // 掛牌市場＋類別欄：預設隱藏、顯示時在最前面
      const hid = S.hiddenCols.includes('市類'), saved = S.hiddenCols.slice();
      S.hiddenCols = S.hiddenCols.filter(k => k !== '市類'); render();
      const first = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')).filter(t => t)[0];
      const r = NR().find(r => r.mkt === '美股' && tagsOf(r)[0] === '市值'), t = colByKey['市類'].get(r).text;
      S.filters['市類'] = {vals:[t]}; render(); const n = document.querySelectorAll('#t tbody tr').length;
      const want = NR().filter(x => colByKey['市類'].get(x).text === t).length;
      delete S.filters['市類']; S.hiddenCols = saved; render();
      return {hid, first, t, n, want};
    });
    check(mc.hid && /掛牌市場/.test(mc.first) && mc.t === '美股｜市值' && mc.n === mc.want && mc.n > 0, `掛牌市場＋類別欄：預設隱藏、顯示時在最前（${mc.first}）、篩「${mc.t}」＝${mc.n} 檔`);
    check(rc.hid && /區域/.test(rc.first) && rc.t === '美國｜市值' && rc.n === rc.want && rc.n > 0, `區域＋類別欄：預設隱藏、顯示時在最前（${rc.first}）、篩「${rc.t}」＝${rc.n} 檔`);
    // 參考項目（台積電、反一、VT）：勾選＝一律顯示（無視其他篩選），沒勾＝隱藏（預設）
    const ref = await page.evaluate(() => {
      const shown = () => { const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')), ci = hs.indexOf('代碼'); return new Set([...document.querySelectorAll('#t tbody tr')].map(t => t.cells[ci].textContent.trim())); };
      const invs = DATA.rows.filter(r => ['反一', '報酬指數'].includes(tagsOf(r)[0])).map(r => r.代碼), set = ks => { document.querySelectorAll('#refBox input').forEach(b => { if (b.checked !== ks.includes(b.dataset.ref)) b.click(); }); };
      const out = {};
      set([]); out.def = ['2330', 'VT', ...invs].every(c => !shown().has(c));                       // 沒勾＝隱藏
      set(['2330']); out.one = shown().has('2330') && !shown().has('VT') && invs.every(c => !shown().has(c));
      S.filters.類 = {vals:['高息']}; render(); out.ignore = shown().has('2330');                    // 無視類別篩選
      document.getElementById('q').value = 'zzzz'; render(); out.ignoreQ = shown().has('2330') && shown().size === 1;   // 無視搜尋
      document.getElementById('q').value = ''; delete S.filters.類; set(REFS); out.all = ['2330', 'VT', ...invs].every(c => shown().has(c));
      return out;
    });
    check(Object.values(ref).every(Boolean), `參考項目（台積電、反一、VT）：預設隱藏、勾選一律顯示且無視其他條件（${JSON.stringify(ref)}）`);
    // 槓桿／反一原型：只留選定原型的槓桿、反一，其他類別不受影響
    const pr = await page.evaluate(() => {
      const shown = () => { const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')), ci = hs.indexOf('代碼'); return new Set([...document.querySelectorAll('#t tbody tr')].map(t => t.cells[ci].textContent.trim())); };
      const lev = DATA.rows.filter(r => tagsOf(r)[0] === '槓桿'), out = {};   // 反一屬於「參考項目」，勾選時不受原型影響，這裡只測槓桿
      const pick = v => { const el = document.getElementById('optProto'); el.value = v; el.dispatchEvent(new Event('change')); };
      pick('個股'); const s1 = shown();
      out.stock = lev.filter(r => tagsOf(r)[1] === '個股').every(r => s1.has(r.代碼)) && lev.filter(r => tagsOf(r)[1] !== '個股').every(r => !s1.has(r.代碼));
      out.others = DATA.rows.filter(r => !['槓桿', '反一'].includes(tagsOf(r)[0]) && !REFS.some(k => isRef(r, k))).every(r => s1.has(r.代碼) || !r.代碼);
      pick(''); const s0 = shown(); out.all = lev.every(r => s0.has(r.代碼));
      return out;
    });
    check(pr.stock && pr.all, `槓桿／反一原型：選「個股」只留個股槓桿、選「全部」還原（${JSON.stringify(pr)}）`);
    // 近兩年、近十年（累積／年化）欄位；年化＝累積換算
    const yr = await page.evaluate(() => {
      const pk = ['py2', 'py2a', 'py10', 'py10a'].every(k => colByKey[k]);
      return {pk, ann:colByKey.py2a.get({recent:{y2:{v:21, s:21}}}).sort};
    });
    check(yr.pk && Math.abs(yr.ann - (Math.sqrt(1.21) - 1) * 100) < 1e-6, `近兩年／近十年欄位存在，年化由累積換算（${JSON.stringify(yr)}）`);
    // 證交所即時報價：開盤前（09:00 以前）沒有成交價時不能用委買價；開盤後沒成交才用委買價
    const mq = await page.evaluate(async () => {
      MK.setProxy('http://mock.local'); const f = window.fetch;
      const msg = (z, t) => ({msgArray:[{c:'00631L', z, b:'23.27_23.26_', y:'22.30', t, d:'20261224', tlong:'1766536620000'}]});
      const run = async (z, t) => { window.fetch = async () => ({ok:true, json:async () => msg(z, t)}); const o = await MK.mis(['00631L']); return o['00631L'] || null; };
      const pre = await run('-', '08:37:00'), open = await run('-', '09:30:00'), trade = await run('23.30', '08:37:00');
      window.fetch = f; MK.setProxy('');
      return {pre, open:open && open.price, trade:trade && trade.price};
    });
    check(mq.pre === null && mq.open === 23.27 && mq.trade === 23.3, `開盤前沒有成交價＝略過（不用委買價）、開盤後才用委買價（${JSON.stringify(mq)}）`);
    // 排名上色：各欄最高 1/5 粗體紅（rk-up）、最低 1/5 墨綠（rk-dn）；回撤、距高點只標最差，距低點只標最高
    const rankCol = name => page.$$eval('#t tbody tr', (trs, name) => {
      const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')), ci = hs.indexOf(name);
      if (ci < 0) return null;
      const cells = trs.map(tr => tr.cells[ci]).filter(td => /%$/.test(td.textContent));
      const pick = k => cells.filter(td => td.className.includes(k));
      const num = td => parseFloat(td.textContent), c = x => x.length ? getComputedStyle(x[0]).color + '|' + getComputedStyle(x[0]).fontWeight : '';
      const up = pick('rk-up'), dn = pick('rk-dn');
      return {n: cells.length, up: up.length, dn: dn.length, upMin: up.length ? Math.min(...up.map(num)) : null, dnMax: dn.length ? Math.max(...dn.map(num)) : null,
        all: cells.map(num), upC: c(up), dnC: c(dn)};
    }, name);
    const near20 = (k, n) => Math.abs(k - n * 0.2) <= Math.max(2, n * 0.04), atMost20 = (k, n) => k <= n * 0.2 + Math.max(2, n * 0.04);
    // 紅漲綠跌：整個表格裡，墨綠（rk-dn）只會出現在負值、粗體紅（rk-up）只會出現在正值
    const signOk = () => page.$$eval('#t tbody td', tds => tds.every(td => !/\brk-dn\b/.test(td.className) || parseFloat(td.textContent) <= 0) && tds.every(td => !/\brk-up\b/.test(td.className) || parseFloat(td.textContent) >= 0));
    for (const [name, upOk, dnOk] of [['2026', 1, 1], ['2025', 1, 1], ['近一年最大回撤', 0, 1], ['近三年最大回撤', 0, 1], ['距52週高點', 0, 1], ['距52週低點', 1, 0], ['最後交易日漲跌', 1, 1]]) {
      const r = await rankCol(name);
      const ok = r && (upOk ? r.up >= 1 && atMost20(r.up, r.n) : r.up === 0) && (dnOk ? r.dn >= 1 && atMost20(r.dn, r.n) : r.dn === 0)
        && (!r.up || r.upMin >= 0) && (!r.dn || r.dnMax <= 0)   // 顯示是四捨五入的（-0.02 顯示成 -0.0%），所以用 >= / <=
        && (!r.up || !r.dn || r.upMin >= r.dnMax) && (!r.up || r.upC === 'rgb(213, 0, 0)|700') && (!r.dn || r.dnC === 'rgb(5, 70, 28)|600');
      check(ok, `排名上色「${name}」：紅 ${r && r.up}（最小 ${r && r.upMin}）／墨綠 ${r && r.dn}（最大 ${r && r.dnMax}）／${r && r.n} 檔`);
    }
    check(await signOk(), '紅漲綠跌：墨綠只出現在負值、粗體紅只出現在正值（各年度與風險欄全表）');
    // 單元：整欄都是正的 → 不會有綠；整欄都是負的 → 不會有紅（用假資料直接呼叫 rankClass）
    const sign = await page.evaluate(() => {
      const y = years[0], col = colByKey['y' + y], mk = vals => vals.map(v => ({returns: {[y]: {v, s: v}}}));
      const run = vals => { const save = [S.rank, rankRows]; S.rank = 'view'; rankRows = mk(vals); cutCache = {}; const out = vals.map(v => rankClass(col, {sort: v})); S.rank = save[0]; rankRows = save[1]; cutCache = {}; return out; };
      return {allPos: run([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), allNeg: run([-1, -2, -3, -4, -5, -6, -7, -8, -9, -10]), mixed: run([-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]), small: run([1, 2, 3, 4])};
    });
    check(sign.allPos.every(c => !c.includes('rk-dn')) && sign.allPos.filter(c => c.includes('rk-up')).length >= 2
      && sign.allNeg.every(c => !c.includes('rk-up')) && sign.allNeg.filter(c => c.includes('rk-dn')).length >= 2
      && sign.mixed.filter(c => c.includes('rk-up')).length >= 2 && sign.mixed.filter(c => c.includes('rk-dn')).length >= 2 && sign.small.every(c => c === ''),
      '整欄都是正的沒有綠色、整欄都是負的沒有紅色；正負參半兩端都標；不到 5 筆不標');
    // 優、劣的前三名：每欄最高／最低的前三個不重複值（rk-1／2／3），各加由深到淺的底色
    const topThree = name => page.$$eval('#t tbody tr', (trs, name) => {
      const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')), ci = hs.indexOf(name);
      const cells = trs.map(tr => tr.cells[ci]).filter(td => /%$/.test(td.textContent)), distinct = [...new Set(cells.map(td => parseFloat(td.textContent)))].sort((a, b) => a - b);
      const bg = td => getComputedStyle(td).backgroundColor, num = td => parseFloat(td.textContent);
      const rk = n => cells.filter(td => td.className.includes('rk-' + n));
      return {top: distinct.slice(-3).reverse(), bot: distinct.slice(0, 3),
        res: [1, 2, 3].map(n => ({n, vals: [...new Set(rk(n).map(num))], bgs: [...new Set(rk(n).map(bg))], cls: [...new Set(rk(n).map(td => td.className.includes('rk-up') || td.className.includes('vol-hi') ? 'up' : 'dn'))]}))};
    }, name);
    const RED = ['rgb(255, 189, 189)', 'rgb(255, 208, 208)', 'rgb(255, 227, 227)'], GRN = ['rgb(180, 219, 191)', 'rgb(205, 232, 212)', 'rgb(227, 243, 231)'];
    for (const [name, wantUp, wantDn] of [['2026', 1, 1], ['近一年最大回撤', 0, 1], ['距52週低點', 1, 0], ['近一年年化波動', 1, 0], ['今年年化波動', 1, 0]]) {
      const r = await topThree(name);
      if (!r.top.length) continue;   // 排程尚未產生該欄資料（例：今年年化波動剛新增）
      let ok = true;
      for (const x of r.res) {
        const ups = x.cls.includes('up'), dns = x.cls.includes('dn');
        const wantVals = [...(wantUp ? [r.top[x.n - 1]] : []), ...(wantDn ? [r.bot[x.n - 1]] : [])].sort((a, b) => a - b);
        ok = ok && JSON.stringify([...x.vals].sort((a, b) => a - b)) === JSON.stringify(wantVals)
          && x.bgs.every(bg => (ups ? [RED[x.n - 1]] : []).concat(dns ? [GRN[x.n - 1]] : []).includes(bg)) && x.bgs.length === (ups ? 1 : 0) + (dns ? 1 : 0);
      }
      check(ok, `優、劣的前三名加由深到淺的底色「${name}」：${JSON.stringify(r.res.map(x => [x.n, x.vals]))}`);
    }
    // 單日漲跌也有前三名底色（顯示只有一位小數，同值很多，所以直接用原始值驗證 rankClass 的前三名）
    const chgRank = await page.evaluate(() => {
      const col = colByKey.chg, vals = BASE.map(r => r.chg).filter(x => x != null), d = [...new Set(vals)].sort((a, b) => a - b);
      const top = d.slice(-3).reverse(), bot = d.slice(0, 3);
      let ok = true, nUp = 0, nDn = 0;
      for (const r of BASE) {
        if (r.chg == null) continue;
        const cls = rankClass(col, col.get(r));
        for (let i = 0; i < 3; i++) {
          if ((r.chg === top[i] && r.chg > 0) !== cls.includes('rk-up rk-' + (i + 1))) ok = false;
          if ((r.chg === bot[i] && r.chg < 0) !== cls.includes('rk-dn rk-' + (i + 1))) ok = false;
        }
        if (cls.includes('rk-up')) nUp++; if (cls.includes('rk-dn')) nDn++;
      }
      return {ok, nUp, nDn, top, bot};
    });
    check(chgRank.ok && chgRank.nUp >= 1 && chgRank.nDn >= 1, `單日漲跌的前三名底色：最高 ${chgRank.top.map(x => x.toFixed(2))}／最低 ${chgRank.bot.map(x => x.toFixed(2))}`);
    await page.selectOption('#view', 'recent'); await page.waitForTimeout(300);
    for (const name of ['近一年', '近三月']) {
      const r = await rankCol(name);
      check(r && atMost20(r.up, r.n) && atMost20(r.dn, r.n) && (!r.up || r.upMin >= 0) && (!r.dn || r.dnMax <= 0), `近期排名上色「${name}」：紅 ${r && r.up}／墨綠 ${r && r.dn}／${r && r.n} 檔，紅只在正值、墨綠只在負值`);
    }
    await page.selectOption('#view', 'year'); await page.waitForTimeout(300);
    // 排名顏色的選項：範圍（目前篩選）、關閉、紅綠對調
    await page.fill('#q', '主動'); await page.waitForTimeout(200);
    await page.selectOption('#rankMode', 'view'); await page.waitForTimeout(200);
    const vw = await rankCol('2026');
    const vwMax = await page.$$eval('#t tbody tr', trs => {
      const hs = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')), ci = hs.indexOf('2026');
      const cells = trs.map(tr => tr.cells[ci]).filter(td => /%$/.test(td.textContent)), vals = cells.map(td => parseFloat(td.textContent));
      const first = cells.filter(td => td.className.includes('rk-1') && td.className.includes('rk-up')).map(td => parseFloat(td.textContent));
      return {max: Math.max(...vals), first};
    });
    check(vw && vw.n >= 5 && atMost20(vw.up, vw.n) && atMost20(vw.dn, vw.n) && vwMax.first.length >= 1 && vwMax.first.every(v => v === vwMax.max), `排名範圍選「目前篩選」（搜尋「主動」）：${vw && vw.n} 列中紅 ${vw && vw.up}／墨綠 ${vw && vw.dn}，第一名是這些列的最高值`);
    await page.evaluate(() => { S.showRef = []; render(); });   // 參考項目勾選時不受搜尋影響，先隱藏
    await page.fill('#q', 'VWRA'); await page.waitForTimeout(200);   // 篩到不到 5 列：不標色
    const few = await page.$$eval('#t tbody tr', trs => ({rows: trs.length, ranked: document.querySelectorAll('#t tbody td[class*="rk-"], #t tbody td.vol-hi').length}));
    check(few.rows < 5 && few.ranked === 0, `排名範圍選「目前篩選」，不到 5 列時不標色（${few.rows} 列）`);
    await page.fill('#q', ''); await page.selectOption('#rankMode', 'off'); await page.waitForTimeout(200);
    const off = await page.$$eval('#t tbody td', tds => tds.filter(td => /(^|\s)(rk-|vol-hi)/.test(td.className)).length);
    check(off === 0, '排名顏色「關閉」：沒有任何排名上色');
    await page.selectOption('#rankMode', 'all'); await page.check('#optSwap'); await page.waitForTimeout(200);
    const sw = await page.evaluate(() => {
      const col = sel => { const td = document.querySelector(sel); return td ? getComputedStyle(td).color : null; };
      const bg = sel => { const td = document.querySelector(sel); return td ? getComputedStyle(td).backgroundColor : null; };
      return {up: col('#t tbody td.rk-up'), dn: col('#t tbody td.rk-dn'), vol: col('#t tbody td.vol-hi'), upBg: bg('#t tbody td.rk-up.rk-1'), dnBg: bg('#t tbody td.rk-dn.rk-1'), cls: document.body.classList.contains('rk-swap')};
    });
    check(sw.cls && sw.up === 'rgb(5, 70, 28)' && sw.dn === 'rgb(213, 0, 0)' && sw.vol === 'rgb(229, 57, 53)' && sw.upBg === 'rgb(180, 219, 191)' && sw.dnBg === 'rgb(255, 189, 189)', `紅綠對調：最高端改綠、最低端改紅（底色同步），年化波動度的紅不變`);
    await page.uncheck('#optSwap'); await page.waitForTimeout(200);
    const back = await page.evaluate(() => ({up: getComputedStyle(document.querySelector('#t tbody td.rk-up')).color, cls: document.body.classList.contains('rk-swap'), S: [S.rank, S.swap]}));
    check(!back.cls && back.up === 'rgb(213, 0, 0)' && back.S.join() === 'all,false', '取消紅綠對調後回到預設（最高端紅）');
    check(chips.length === nGlobal && chips.every(t => t === '全球') && jp === 4, `區域只有「全球」用標籤樣式（${chips.length} 檔），日本只有文字顏色（${jp} 檔）`);
    // 年度範圍：起點／終點兩個下拉選單（預設近 3 年；終點可早於今年；起點晚於終點時自動拉齊）
    const yrCols = () => page.$$eval('#t thead tr.cols th', a => a.map(t => t.textContent.replace(/[⇅▼▲▾\s]/g, '')).filter(h => /^\d{4}$/.test(h)));
    const ys = await page.evaluate(() => DATA.years);
    check((await yrCols()).join() === ys.slice(0, 3).join(), `年度範圍預設近 3 年：${(await yrCols()).join('、')}`);
    await page.selectOption('#yTo', String(ys[2])); await page.selectOption('#yFrom', String(ys[5]));
    check((await yrCols()).join() === ys.slice(2, 6).join(), `年度範圍可選任一段：${ys[5]}～${ys[2]}（${(await yrCols()).join('、')}）`);
    await page.selectOption('#yFrom', String(ys[0]));   // 起點晚於終點 → 終點跟著拉齊
    check((await page.$eval('#yTo', e => e.value)) === String(ys[0]) && (await yrCols()).join() === String(ys[0]), '起點晚於終點時，終點自動拉齊');
    await page.selectOption('#yTo', String(ys[3]));      // 終點早於起點 → 起點跟著拉齊
    check((await page.$eval('#yFrom', e => e.value)) === String(ys[3]) && (await yrCols()).join() === String(ys[3]), '終點早於起點時，起點自動拉齊');
    await page.selectOption('#yTo', String(ys[0])); await page.selectOption('#yFrom', String(ys[2]));   // 還原預設，後面的測試沿用
    {   // 舊版狀態 S.span（近 N 年）轉成起點／終點
      const old = await browser.newContext({viewport:{width:1400, height:900}, serviceWorkers:'block'});
      await old.route(/\/(chart|mis|twname)\/|\/etfnav/, r => r.fulfill({status:500, body:'offline'}));
      await old.addInitScript(() => { try { if (!localStorage.getItem('etf-state')) localStorage.setItem('etf-state', JSON.stringify({span:5})); } catch (e) {} });
      const op = await old.newPage(); await op.goto(BASE + 'returns.html');
      await op.waitForFunction(() => typeof LIVE !== 'undefined' && LIVE.state !== 'loading', null, {timeout:20000});
      const got = await op.evaluate(() => [S.yFrom, S.yTo, 'span' in S]);
      check(got[0] === ys[4] && got[1] === ys[0] && !got[2], `舊版「近 5 年」轉成 ${got[0]}～${got[1]}`);
      await old.close();
    }
    const nmHtml = await page.$$eval('#t .nm', a => a.map(e => e.innerHTML));
    check(nmHtml.some(h => h.includes('<br>')) && nmHtml.filter(h => h.includes('<br>')).every(h => /(<\/span>|[A-Za-z0-9)）%])<br>[一-鿿0-9]/.test(h)), '名稱太長折行時，換行放在英文與中文之間（不用 … 截斷）');
    // 顯示發行商：預設不勾（只顯示品名，title 為全名）；勾選後英文在上（略小）、手機分兩行、電腦同一行
    const vti = await page.$$eval('#t tbody tr', trs => { const tr = trs.find(t => t.cells[0] && t.textContent.includes('全美股市')); const td = tr && tr.querySelector('td.stk'); return td ? [td.textContent.trim(), td.title] : null; });
    check(vti && vti[0] === '全美股市' && vti[1] === 'Vanguard全美股市', `預設不顯示發行商（只顯示品名），滑鼠移上去顯示全名：${vti && vti.join(' ／ ')}`);
    await page.check('#optIssuer');
    const two = await page.$$eval('#t .nm.two', a => a.map(e => [e.querySelector('.en').textContent, e.textContent]));
    check(two.length >= 8 && two.every(([en, t]) => /^[A-Za-z][A-Za-z-]{2,}[A-Za-z]$/.test(en) && t.length > en.length) && two.some(([en, t]) => en === 'ProShares' && t.startsWith('ProShares兩倍')) && two.some(([en]) => en === 'T-Rex'), `勾選顯示發行商：英文開頭的名稱帶發行商（${two.length} 檔）`);
    const brD = await page.$eval('#t .nm.two br', b => getComputedStyle(b).display);
    await page.setViewportSize({width:390, height:800});
    const brM = await page.$eval('#t .nm.two br', b => getComputedStyle(b).display);
    await page.setViewportSize({width:1280, height:720});
    check(brD === 'none' && brM !== 'none', `電腦／平板不換行（br：${brD}），手機換行（br：${brM}）`);
    await page.uncheck('#optIssuer');

    // 分割當天又大漲跌（1 拆 8 又跌 9.5%，r≈8.9）：分割比例取最接近的常見比例 8，不能當成 9
    const spl = await page.evaluate(() => {
      const ts = [1735603200, 1735689600, 1767312000, 1798070400];   // 2024-12-31 ... 
      const c = [140, 140.9, 15.9, 24.42];
      const j = {meta:{gmtoffset:28800}, timestamp:ts, indicators:{quote:[{close:c}], adjclose:[{adjclose:c}]}, events:{splits:{a:{date:1767312000, numerator:8, denominator:1}}}};
      return parseChart(j).pts.map(p => p.c);
    });
    check(Math.abs(spl[1] - 140.9 / 8) < 1e-9 && spl[3] === 24.42, `有分割事件：用事件比例 8，不用價格推算（${spl[1]}）`);

    // 名稱旁標示：stale＝紅色驚嘆號、splits＝分割旗標（提示文字含日期與比例）
    const fl = await page.evaluate(() => ({
      none:flagsHtml({}), bad:flagsHtml({stale:'證交所讀取失敗'}), sp:flagsHtml({splits:[['2026-12-08', 8], ['2018-10-18', 0.25]]})}));
    check(fl.none === '' && fl.bad.includes('class="flag bad"') && fl.sp.includes('2026/12/08 1 拆 8') && fl.sp.includes('2018/10/18 4 合 1'), `名稱旁標示（${fl.sp}）`);

    // 0052：1 拆 7，事件日期（11/19）比實際跳動（11/17）晚兩天
    const s7 = await page.evaluate(() => {
      const ts = [1763078400, 1763337600, 1763424000, 1763510400];   // 11/14、11/17、11/18、11/19（UTC 00:00）
      const c = [350, 49.5, 50, 50.5];
      return parseChart({meta:{gmtoffset:28800}, timestamp:ts, indicators:{quote:[{close:c}], adjclose:[{adjclose:c}]}, events:{splits:{a:{date:1763510400, numerator:7, denominator:1}}}}).pts.map(p => p.c);
    });
    check(Math.abs(s7[0] - 50) < 1e-9 && s7[3] === 50.5, `分割事件日期與跳動差兩天：仍用事件比例 7（${s7}）`);

    // 已確認清單（row.splits）：沒有 Yahoo 事件也照登記的跳動日與比例調整；已調整過的不動
    const kn = await page.evaluate(() => {
      const ts = [1763078400, 1763337600, 1763424000, 1763510400], c = [350, 49.5, 50, 50.5];
      const mk = cc => ({meta:{gmtoffset:28800}, timestamp:ts, indicators:{quote:[{close:cc}], adjclose:[{adjclose:cc}]}});
      return {raw:parseChart(mk(c), [['2025-11-17', 7]]).pts[0].c, done:parseChart(mk([50, 49.5, 50, 50.5]), [['2025-11-17', 7]]).pts[0].c, none:parseChart(mk(c), []).pts[0].c};
    });
    check(Math.abs(kn.raw - 50) < 1e-9 && kn.done === 50 && kn.none === 350, `已確認清單照登記調整、已調整過不動、不用價格推算（${JSON.stringify(kn)}）`);

    // Python 與瀏覽器計算一致
    const diff = await page.evaluate(cases => {
      const out = [];
      const cmp = (got, want, p) => {
        if (want && typeof want === 'object') { for (const k of new Set([...Object.keys(want), ...Object.keys(got || {})])) cmp(got && got[k], want[k], `${p}.${k}`); return; }
        if (typeof want === 'number' ? Math.abs(got - want) > 1e-9 : got !== want) out.push(`${p}: ${got} ≠ ${want}`);
      };
      for (const [k, c] of Object.entries(cases)) {
        const pts = c.pts.map(([day, cl, a]) => ({y:+day.slice(0, 4), m:+day.slice(5, 7), day, c:cl, a}));
        const divs = c.divs.map(([day, v]) => ({y:+day.slice(0, 4), day, v}));
        cmp(riskStats(pts, divs), c.expect.risk, `${k}.risk`);
        cmp(recentReturns(pts, divs), c.expect.recent, `${k}.recent`);
      }
      return out;
    }, CASES);
    check(!diff.length, `Python 與網頁的風險指標、近期報酬率一致${diff.length ? '：' + diff.slice(0, 3).join('；') : ''}`);

    // 多類別篩選：聯集、交集（預期值由資料算出）
    await page.evaluate(() => { S.showRef = []; document.querySelectorAll('#refBox input').forEach(b => b.checked = false); render(); });   // 篩選測試以參考項目隱藏為基準
    const expect = await page.evaluate(() => {
      const t = r => String(r.類).split('、');
      return {or:NR().filter(r => t(r).includes('主動') || t(r).includes('高息')).length,
              and:NR().filter(r => t(r).includes('主動') && t(r).includes('高息')).length};
    });
    const shown = () => page.$$eval('#t tbody tr', a => a.length);
    await page.evaluate(() => { S.filters.類 = {vals:['主動', '高息']}; render(); });
    check(await shown() === expect.or, `類別篩選任一符合（主動、高息）＝ ${expect.or} 檔`);
    await page.evaluate(() => { S.filters.類 = {vals:['主動', '高息'], and:true}; render(); });
    check(await shown() === expect.and, `類別篩選都要符合（主動且高息）＝ ${expect.and} 檔`);
    await page.evaluate(() => { delete S.filters.類; render(); });

    // 掛牌市場：預設不顯示欄位，改用上方查詢條件勾選；欄位叫出來後與欄名篩選同步（市場由資料動態決定）
    const heads = () => page.$$eval('#t thead tr.cols th', a => a.map(t => t.textContent.replace(/[⇅▼▲▾]/g, '').trim()));
    const mk = await page.evaluate(() => {
      const order = DATA.marketOrder || [], cnt = {};
      for (const r of NR()) if (r.mkt && !noListing(r)) cnt[r.mkt] = (cnt[r.mkt] || 0) + 1;
      const want = Object.keys(cnt).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
      return {cnt, want, total:NR().length, boxes:[...document.querySelectorAll('#mktf input')].map(b => b.value)};
    });
    const markets = Object.keys(mk.cnt), other = m => mk.total - mk.cnt[m];
    check(!mk.boxes.includes('外匯') && !mk.boxes.includes('加密貨幣'), '外匯、加密貨幣不在掛牌市場勾選列');
    check(!(await heads()).includes('掛牌市場'), '掛牌市場欄預設不顯示');
    check(mk.boxes.join() === mk.want.join() && mk.boxes.includes('台股') && mk.boxes.includes('美股'), `查詢條件列出市場：${mk.boxes.join('、')}`);
    await page.uncheck('#mktf input[value="台股"]');
    check(await shown() === other('台股'), `取消勾選台股＝顯示其餘 ${other('台股')} 檔（欄位隱藏時篩選仍有效）`);
    for (const m of markets.filter(m => m !== '台股' && m !== '美股')) await page.uncheck(`#mktf input[value="${m}"]`);
    const nl = mk.total - Object.values(mk.cnt).reduce((x, y) => x + y, 0);   // 外匯、加密貨幣：不受掛牌市場篩選
    check(await shown() === mk.cnt['美股'] + nl, `只勾美股＝${mk.cnt['美股']} 檔＋外匯、加密貨幣 ${nl} 檔（不受掛牌市場影響）`);
    await page.evaluate(() => { S.hiddenCols = S.hiddenCols.filter(k => k !== 'mkt'); render(); });   // 叫出欄位
    const hs = await heads();
    check(hs.indexOf('掛牌市場') === hs.indexOf('區域') + 1, '從「欄位」叫出後，掛牌市場欄在區域右邊');
    await page.click('#t thead button[data-f="mkt"]'); await page.waitForSelector('.pop .list');
    const popState = await page.$$eval('.pop .list input', a => Object.fromEntries(a.map(b => [b.value, b.checked])));
    check(popState['美股'] === true && markets.filter(m => m !== '美股').every(m => popState[m] === false), '欄名的篩選視窗與查詢條件同步');
    await page.evaluate(() => closePop());
    for (const m of markets.filter(m => m !== '美股')) await page.check(`#mktf input[value="${m}"]`);
    check(await shown() === mk.total && await page.evaluate(() => !S.filters.mkt), `全部勾選＝不篩選，顯示全部 ${mk.total} 檔（${markets.map(m => m + ' ' + mk.cnt[m]).join('、')}）`);
    await page.evaluate(() => { S.hiddenCols.push('mkt'); render(); });   // 還原預設

    await page.evaluate(() => { S.showRef = [...REFS]; document.querySelectorAll('#refBox input').forEach(b => b.checked = true); render(); });   // 還原：之後的測試以全部顯示為基準
    // 類別顏色：各類別顏色互不相同（報酬指數、加權指數不加色）、槓桿為粗體
    const tagStyle = await page.evaluate(() => {
      const out = {};
      for (const sp of document.querySelectorAll('#t tbody td span[class*="t-"]')) {
        const m = /(?:^|\s)t-(\S+)/.exec(sp.className); if (!m) continue;
        const st = getComputedStyle(sp); out[m[1]] = {color:st.color, weight:+st.fontWeight, plain:st.color === getComputedStyle(document.body).color};
      }
      return out;
    });
    const colored = Object.entries(tagStyle).filter(([k]) => !['報酬指數', '加權指數'].includes(k));
    check(colored.length >= 11 && new Set(colored.map(([, v]) => v.color)).size === colored.length, `${colored.length} 個類別的顏色互不相同`);
    check(tagStyle['槓桿'] && tagStyle['槓桿'].weight >= 600, '槓桿為粗體');
    check(['報酬指數', '加權指數'].every(k => !tagStyle[k] || tagStyle[k].plain), '報酬指數、加權指數維持預設顏色');

    // 表頭全選：點一下全選、再點一下全部取消
    await page.click('#pickAll');
    check(await page.evaluate(n => S.picked.length === n && document.getElementById('pickAll').checked, nRows), '全選後全部勾選且打勾');
    await page.click('#pickAll');
    check(await page.evaluate(() => S.picked.length === 0 && !document.getElementById('pickAll').checked), '再點一次全部取消');

    // 匯出圖片
    const [dl] = await Promise.all([page.waitForEvent('download', {timeout:15000}), page.click('#expBtn')]);
    check(/^etf-returns-\d{8}.*\.png$/.test(dl.suggestedFilename()), `匯出圖片（${dl.suggestedFilename()}）`);

    // ---- VT 前 10 大頁：共用同一套程式、清單固定、狀態獨立 ----
    await page.goto(BASE + 'returns.html');
    await page.evaluate(() => localStorage.setItem('etf-removed', JSON.stringify(['2330', 'AAPL'])));   // 主頁移除過的項目，不應影響 VT 頁
    await page.goto(BASE + 'vt.html'); await page.waitForSelector('#t tbody tr');
    const vt = await page.evaluate(() => {
      const heads = [...document.querySelectorAll('#t thead tr.cols th')].map(t => t.textContent.replace(/[⇅▼▲▾]/g, '').trim());
      const wi = heads.indexOf('VT權重'), ci = heads.indexOf('代碼');
      const rows = [...document.querySelectorAll('#t tbody tr')];
      return {n:rows.length, codes:rows.map(t => t.cells[ci].textContent), wts:rows.map(t => parseFloat(t.cells[wi].textContent)),
        hasManage:!!document.querySelector('.manage'),
        rmShown:[...document.querySelectorAll('.rm')].some(b => getComputedStyle(b).display !== 'none'),
        hidden:S.hiddenCols.includes('nav') && S.hiddenCols.includes('mkt'), keys:Object.keys(localStorage), title:document.title,
        have:DATA.rows.map(r => r.代碼)};
    });
    check(vt.n === 11 && vt.codes[0] === 'VT', `VT 頁列出 VT＋前 10 大（${vt.n} 列，第一列 ${vt.codes[0]}）`);
    check(vt.wts.every((w, i) => i === 0 || w <= vt.wts[i - 1]), `預設依「VT 權重」由大到小（${vt.wts.slice(0, 4).join('、')}…）`);
    check(['2330', 'AAPL'].every(c => vt.codes.includes(c)), '主頁移除 2330、AAPL 不影響 VT 頁');
    check(!vt.hasManage && !vt.rmShown, 'VT 頁沒有「新增代碼、管理」連結與「✕」移除鈕');
    check(vt.hidden && vt.keys.includes('etf-state-vt') && vt.title.includes('VT 前 10 大'), 'VT 頁欄位預設隱藏掛牌市場與淨值，狀態存在 etf-state-vt');
    const [dlv] = await Promise.all([page.waitForEvent('download', {timeout:15000}), page.click('#expBtn')]);
    check(/^vt-top10-\d{8}.*\.png$/.test(dlv.suggestedFilename()), `VT 頁匯出圖片（${dlv.suggestedFilename()}）`);
    await page.goto(BASE + 'returns.html');
    check(await page.evaluate(() => !DATA.rows.some(r => r.代碼 === '2330') && !!localStorage.getItem('etf-state')), '主頁照常套用自己的移除清單、狀態獨立');
    await page.evaluate(() => localStorage.removeItem('etf-removed'));

    // ---- 主動型比較頁 ----
    await page.goto(BASE + 'compare.html');
    await page.waitForSelector('#t tbody tr');
    const cmp = await page.evaluate(() => ({active, info:document.getElementById('info').textContent,
      want:D.funds.filter(f => String(f.類).split('、').includes('主動')).length}));
    check(cmp.active.length === cmp.want && cmp.want > 0, `主動型比較：${cmp.want} 檔（${cmp.info}）`);
    check(await page.$eval('#svg', s => s.querySelectorAll('path.ln').length > 0), '主動型比較：走勢圖有畫線');
    const [dl2] = await Promise.all([page.waitForEvent('download', {timeout:15000}), page.click('#expBtn')]);
    check(/^active-compare-\d{8}-.*\.png$/.test(dl2.suggestedFilename()), `主動型比較：匯出圖片（${dl2.suggestedFilename()}）`);

    // ---- 其他頁 ----
    for (const p of ['index.html', 'watchlist.html']) { await page.goto(BASE + p); await page.waitForTimeout(500); }
    check(await page.$$eval('#list tbody tr, table tbody tr', a => a.length) > 0, '追蹤清單頁有列出清單');

    check(!errs.length, `所有頁面沒有 JS 錯誤${errs.length ? '：' + errs.join('；') : ''}`);
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} 項失敗` : '\n全部通過');
  process.exit(failed ? 1 : 0);
})();

# 投資工具・ETF 含息報酬率

台股／ETF 各年度與近期含息報酬率網站（GitHub Pages），可加入手機主畫面當 App。使用者以繁體中文溝通，回覆一律用繁體中文。

## 檔案

| 檔案 | 用途 |
|---|---|
| `stocks.csv` | 預設清單。欄位：區,類,代碼,名稱,除息,Yahoo代號,成立 |
| `build.py` | 排程執行：抓 Yahoo（缺歷史時改用證交所）算報酬率，輸出 `returns.html`，已結束年度記在 `history.json` |
| `template.html` | 報酬率頁的版面（兩頁共用）；`build.py` 依頁面設定 `PAGES` 把標題、頁面設定（`/*PAGE*/`）、資料（`/*DATA*/null`）、代理網址（`/*PROXY*/`）填進去，產生 `returns.html` 與 `vt.html` |
| `returns-state.js` → `returns-table.js` → `returns-ui.js` → `returns-calc.js` → `returns-live.js` → `returns.js` / `returns.css` | 報酬率頁與 VT 頁共用的程式（一般 script，依這個順序載入、共用全域；改這些檔就好，不用動 HTML）與樣式。state＝資料、欄位定義、狀態 `S`；table＝篩選、表頭、名稱顯示、表身；ui＝彈出選單、事件、字體、匯出圖片；calc＝近期報酬率、風險指標、Yahoo 日K解析、自訂項目計算；live＝即時報價更新與輪詢；returns.js＝自訂追蹤清單、選項事件接線、啟動。頁面差異由 `PAGE` 設定決定：狀態 key、是否有自訂追蹤清單、預設排序、權重欄、匯出標題 |
| `market.js` | 報酬率頁與主動型比較頁共用：資料代理網址、證交所即時報價（`MK.mis`）、ETF 淨值（`MK.etfNav`）、日期推算（`MK.periodTarget`） |
| `export.js` | 各頁共用的「匯出圖片」（`TableImage.exportTable`）：表格畫成 PNG，排序欄底色與 ▼／▲、說明、圖示 |
| `returns.html` / `vt.html` | 產生出來的頁面（版面＋資料），由排程或 `python3 build.py --html-only` 產生，不要手改 |
| `vt_top10.json` | 「VT 前 10 大成份股」頁的清單（VT 本身＋前 10 大，含約略權重與資料日期）。**名單不會自動更新**，每季依 `.claude/skills/update-vt-top10/SKILL.md` 更新 |
| `app.js` | 各頁共用：`CHANGELOG`（更新內容通知）、PWA 安裝、service worker 註冊 |
| `compare.html` / `compare.js` | 「主動型比較」頁；讀 `build.py` 產生的 `compare.json`（類別「主動」與 0050 的每日收盤、還原價、除息，以及台灣報酬指數每日值）|
| `watchlist.html` / `watchlist.js` | 「我的追蹤清單」；使用者自訂項目存在瀏覽器 |
| `worker.js` | Cloudflare Worker（資料代理），網址在 `proxy.txt`。**使用者要自己到 Cloudflare 貼上部署**，改了要附完整程式碼請他部署 |
| `splits.json` / `splits.py` | 已確認的股票分割／反分割（代碼 → [價格跳動日, 比例, 備註]；1 拆 8＝8、7 合 1＝1/7），發生後不會再變。排程依它調整歷史價格（Yahoo 已調整過的自動略過），**不用價格推算**。Yahoo 出現清單沒有的新分割事件時，執行記錄會印「Yahoo 新分割事件…請核對後加進 splits.json」，核對（日期取價格實際跳動日、比例查公告）後新增；Yahoo 有事件但不是分割的放 `_ignore`。名稱旁 ⚑ 顯示的就是這份清單 |
| `twse.py` | 證交所資料讀取（指數每日值、個股／ETF 每日收盤與除息、流量限制鎖與重試），由 `build.py` 引入 |
| `tools/code_size.py` | 程式規模檢查：列出超過門檻的檔案與函式（重構建議的依據） |
| `tests/` | 自動測試：`test_build.py`（Python 計算）、`web_test.js`（Playwright 網頁）、`fixtures/calc_cases.json`（Python 與網頁共用的計算案例）。PR 會由 `.github/workflows/test.yml` 自動執行 |
| `.github/workflows/update.yml` | 「更新報酬率」：平日台北 15:17、06:17（常延遲數小時），可手動觸發 |

## 每次改動的規則

- **每次改動（新功能、清單變動、使用者看得到的修正）**：在 `app.js` 的 `CHANGELOG` 最前面加一筆（`id` 遞增、`date` 為今天）。使用者開著網頁時會在 15 分鐘內（或回到 App 時）看到「有新版本」提示，下次打開會看到「網站更新了」；沒加就不會通知。只有排程資料更新不用加。
- **`stocks.csv`**：
  - 「類」可以有 1～3 個類別，以「、」分隔（如 `主動、高息`），第一個是主要類別（顏色、排序依它）。分類規則見 `.claude/skills/add-etf/SKILL.md`。
  - 名稱可留空：台股會自動用證交所中文簡稱，其他用 Yahoo 名稱；確認後再把名稱寫回 CSV（「我的追蹤清單」頁直接讀 CSV）。
  - 「除息」「成立」欄有填就以填的為準（Yahoo 台股歷史只到 2000／2008 年，舊標的的成立年要手動填）。
  - 含逗號的值（如 `1,4,7,10`）要加引號；用 Python `csv` 模組改，不要手打。
- **兩頁都有的功能寫成共用**（`market.js`、`export.js`、`returns-*.js`），不要各寫一份；新增頁面時在 `build.py` 的 `PAGES`、`NAVS` 加設定，並更新各頁導覽、`sw.js`、`update.yml` 的提交清單。
- **改了 `template.html` 或任何 js／css（含 `app.js`）後執行 `python3 build.py --html-only`**：用現有資料重新產生 `returns.html`，並更新各頁引用的版本號（`xxx.js?v=雜湊`），瀏覽器才會抓新程式。
- 兩種報酬率：`v`＝股息再投入（還原價），`s`＝股息不再投入（預設）。新增計算時兩種都要算，Python（`build.py`）與瀏覽器（`returns-calc.js` 的 `analyzeJS`／`riskStats`／`recentReturns`、`returns-live.js` 的 `liveQuote`）邏輯要一致；在 `tests/fixtures/calc_cases.json` 加案例（預期值用 Python 算），網頁測試會比對兩邊結果。
- 手機寬度（< 600px）要能一打開就看到報酬率欄；新增欄位時考慮手機預設隱藏（`MOBILE_HIDDEN`）。

## 程式規模與重構

- 每次改完程式、commit 前執行 `python3 tools/code_size.py`。若有檔案超過 1000 行、函式超過 120 行，或同一段邏輯要改第二個地方，就在回覆最後**提出重構建議**，等使用者同意才做。評估與執行方式見 `.claude/skills/refactor/SKILL.md`。
- 使用者說先不用的，不要每次都提；明顯變嚴重時再提。

## 流程

1. 在指定分支開發，commit 訊息用繁體中文。
2. 需要真實資料驗證時，**對分支**觸發「更新報酬率」（workflow_dispatch，ref＝分支），完成後 `git pull` 檢查 `returns.html` 裡的 `DATA`。
3. 開 PR，說明改了什麼、怎麼驗證。**核對（測試、分支上的真實資料）沒問題就直接合併**，合併後回報結果；有需要使用者決定的事項（分類不確定、規格有疑問）、核對發現問題、或需要使用者部署 Worker 時，才先問再合併。
4. 合併時若 `returns.html` 和 main 的排程更新衝突：保留分支版本，合併後對 main 再觸發一次「更新報酬率」。
5. 需要時合併後對 main 觸發「更新報酬率」，並回報結果（例：新標的的名稱、除息、今年報酬率）。

## 測試

- 本機：`python3 -m unittest discover -s tests -v` 與 `node tests/web_test.js`（自己起 8799 埠伺服器，資料代理請求一律模擬失敗）。開 PR 前兩個都要過；PR 上 GitHub Actions「測試」也會跑。

## 測試環境限制

雲端工作環境**連不到 Yahoo、證交所與 Cloudflare Worker**：
- Python：用 monkeypatch 模擬 `fetch_chart`、`twse_json` 等測試計算。
- 網頁：用 `python3 -m http.server` 起本機伺服器，Playwright（`playwright-core`，Chromium 在 `/opt/pw-browsers/chromium`，需 `--headless=new`）以 `route` 攔截 `**/chart/**`、`**/mis/**` 回傳模擬資料。
- 真實資料只能靠 GitHub Actions 上的「更新報酬率」驗證。

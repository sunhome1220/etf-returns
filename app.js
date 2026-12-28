// 各頁共用：手機 App（加入主畫面）、更新內容通知。
// 新增功能時，在 CHANGELOG 最前面加一筆（id 遞增）；使用者下次打開會看到上次之後的更新內容。
const CHANGELOG = [
  {id:141, date:'2026-12-28', items:[
    '名稱旁新增小標示：⚑＝這檔有股票分割（滑過或點一下看日期與比例，歷史價格已調整）；紅色 ! ＝資料異常（例如證交所讀取失敗，沿用上次的資料）',
    '修正：富邦台灣科技（0052，去年 1 拆 7）近兩年／近三年報酬被算成 −70% 的錯誤。分割改以已確認的清單（splits.json：日期與比例）為準，不再用價格推算；Yahoo 出現新的分割事件才會提醒核對',
    '修正：證交所讀取失敗時，不再讓補歷史的標的（如 00972）今年報酬變成錯誤的數字，改沿用上次完整的資料',
  ]},
  {id:140, date:'2026-12-28', items:[
    '分割調整改讀 Yahoo 的分割事件（真實日期與比例），不再由價格推算；有分割的標的會記錄分割日期與比例',
  ]},
  {id:139, date:'2026-12-28', items:[
    '修正：股票分割當天又大漲跌時，分割比例被誤判（例如 0053 今年 1 拆 8 被當成 1 拆 9，今年報酬多算約 17 個百分點，正確約 +38.5%）；現在分割比例只取常見比例中最接近的',
  ]},
  {id:138, date:'2026-12-24', items:[
    '內部整理：資料更新程式拆檔，功能不變',
  ]},
  {id:137, date:'2026-12-24', items:[
    '「近期」視圖新增近兩年、近十年報酬率（累積、年化，在選項勾選「累積」「年化」顯示）；近十年需要較長的歷史資料，上市未滿十年顯示「上市未滿」',
  ]},
  {id:136, date:'2026-12-24', items:[
    '修正：台股開盤前（09:00 以前）不再用委買價當現價——之前盤前打開網頁，正二等標的會顯示假的上漲（例如昨天大跌卻顯示 +4%），今年報酬率也被帶偏；現在盤前沿用昨日收盤資料，開盤有成交後才即時更新',
  ]},
  {id:135, date:'2026-12-18', items:[
    '查詢選項新增「槓桿／反一原型」：可只看原型是市值（大盤指數）、主題（產業指數）、個股或債券的槓桿與反一標的（例如只看個股槓桿 NVDL、TSLL）；其他類別不受影響',
  ]},
  {id:134, date:'2026-12-17', items:[
    '「參考項目」加入「報酬指數」：台灣報酬指數等指數類標的可和台積電、反一、VT 一樣勾選顯示或隱藏（預設不勾）',
  ]},
  {id:133, date:'2026-12-14', items:[
    '預設清單加入「VT正二(模擬)」：用 VT 的每日報酬模擬每日重設 2 倍（假設借貸利率 3%、管理費 0.6%，不配息），不是真實產品的績效，沒有即時報價；掛牌市場顯示「模擬」',
  ]},
  {id:132, date:'2026-12-12', items:[
    '「參考項目」（台積電、反一、VT）改為直接控制顯示：勾選＝一律顯示，不受類別、市場、搜尋等條件影響；沒勾＝隱藏（預設都不勾）',
  ]},
  {id:131, date:'2026-12-12', items:[
    '查詢選項新增「參考項目」：台積電、反一、VT 可勾選顯示或隱藏（預設都顯示），方便只看 ETF 或只留參考標的；原本的「槓桿反一跟原型」選項移除（槓桿／反一會因任一類別被勾而顯示，要隱藏反一就取消「反一」）',
  ]},
  {id:130, date:'2026-12-11', items:[
    '年度報酬率的資料起點延伸到 2008 年：年度範圍選單可選 2008、2009（預設仍顯示最近幾年）。只有 Yahoo 有完整歷史的標的才有這兩年，證交所指數與較新的 ETF 顯示空白或尚未成立',
  ]},
  {id:129, date:'2026-12-10', items:[
    '00690 兆豐藍籌30 的類別改為「主題」：追蹤的臺灣藍籌30指數以獲利、股利條件篩選成分股，不是單純的市值加權',
  ]},
  {id:128, date:'2026-12-10', items:[
    '預設清單加入台股 ETF：00913 兆豐台灣晶圓製造、00891 中信關鍵半導體、00892 富邦台灣半導體、00947 台新臺灣IC設計（主題）、00690 兆豐藍籌30（市值）',
  ]},
  {id:127, date:'2026-12-10', items:[
    '新增「區域＋類別」欄（如「美國｜市值」，預設隱藏，放在最前面）：從「欄位」叫出來，用欄名的篩選一次勾選特定組合（例如只看「美國｜市值」和「台灣｜高息」）','同樣新增「掛牌市場＋類別」欄（如「台股｜高息」「美股｜市值」，預設隱藏、放在最前面），用掛牌的交易所＋類別組合查詢',
  ]},
  {id:126, date:'2026-12-09', items:[
    '「規模」欄美化：欄名「規模（台幣）」，數字自帶單位（6,056億、2.6兆）；美、英股的規模是 Yahoo 依匯率換算，前面加「≈」',
  ]},
  {id:125, date:'2026-12-09', items:[
    '「規模」欄名標明單位：「規模（億台幣）」',
  ]},
  {id:124, date:'2026-12-09', items:[
    '修正：「規模」是整數，不再跟著「小數位數」顯示 .00（例：26,332）',
  ]},
  {id:123, date:'2026-12-09', items:[
    '「規模」欄加入美、英股 ETF：Yahoo 基金資產規模依匯率換算成億元台幣（每次排程更新；Yahoo 沒資料的留白）。美英股不加淨值',
  ]},
  {id:122, date:'2026-12-06', items:[
    '近一年 Sharpe 可自訂無風險利率：查詢選項多一格「Sharpe 無風險利率」（預設 1.5%，約台灣定存），Sharpe ＝（近一年報酬率 − 無風險利率）÷ 近一年年化波動',
  ]},
  {id:121, date:'2026-12-06', items:[
    '新增「近一年 Sharpe」欄：近一年報酬率 ÷ 近一年年化波動（無風險利率 0%），報酬隨「股息再投入／不再投入」；電腦預設顯示、手機預設隱藏，最高／最低的 1/5 有排名顏色',
  ]},
  {id:120, date:'2026-12-06', items:[
    '修正：發行商名稱含連字號的（T-Rex 兩倍 Strategy）在沒勾「顯示發行商」時也會隱藏發行商',
  ]},
  {id:119, date:'2026-12-06', items:[
    '「掛牌市場」只列真正的交易所（台股、美股、英股）：外匯、加密貨幣不是掛牌商品，移出勾選列，也不受它篩選；要只看它們請用「類別」的匯率、加密貨幣',
  ]},
  {id:118, date:'2026-12-06', items:[
    '新增「規模」欄（億元）：台股 ETF 的基金規模＝證交所發行受益權單位數 × 淨值；其他標的沒有來源顯示空白。電腦預設顯示，手機預設隱藏，可從「欄位」開啟',
  ]},
  {id:117, date:'2026-12-06', items:[
    '類別篩選：「槓桿跟原型」改為預設開啟——沒勾「反一」或「槓桿」時，它們不會因為原型類別（如市值）被勾而跑出來；想連原型一起看，可到選項關掉',
  ]},
  {id:116, date:'2026-12-06', items:[
    '波動度欄名標清楚期間：「近一年年化波動」（原「年化波動度」，本來就是近 12 個月）；新增「今年年化波動」（年初至今，手機預設隱藏，可從「欄位」叫出）',
  ]},
  {id:115, date:'2026-12-06', items:[
    '預設清單加入台灣發行的債券 ETF：投資等級債 00720B 元大投資級公司債、00725B 國泰投資級公司債；非投資等級債 00710B 復華彭博非投等債、00953B 群益優選非投等債',
  ]},
  {id:114, date:'2026-12-06', items:[
    '匯出圖片的主標題依篩選自動變化：例如篩「槓桿」→「槓桿型 ETF 含息報酬率」、「美國＋債券」→「美國債券型 ETF 含息報酬率」，沒篩選維持「ETF 含息報酬率」',
  ]},
  {id:113, date:'2026-12-05', items:[
    '表格格線修正：名稱欄左右兩側原本是雙線、比其他格線粗，現在所有格線粗細一致（固定欄與表頭捲動時格線也不會消失）',
  ]},
  {id:112, date:'2026-12-05', items:[
    '匯出圖片的副標題拿掉「依…排序」（排序欄本來就有底色與 ▼／▲，一目了然）；報酬率頁、主動型比較頁都一樣',
  ]},
  {id:111, date:'2026-12-05', items:[
    '匯出圖片的文字優化：副標題太長時折成多行、不再用「…」截斷；說明與頁尾依標點斷行（日期時間、算式不拆開），算法說明與今年／近期說明分段',
  ]},
  {id:110, date:'2026-12-05', items:[
    '類別欄只顯示第一個（主要）類別，版面更乾淨；其餘類別仍可用在篩選，滑鼠移到類別上可看完整類別',
  ]},
  {id:109, date:'2026-12-05', items:[
    '槓桿型、反一型的類別多記一個「原型」（例：TMF＝槓桿、債券；SOXL＝槓桿、主題）；查詢選項新增「槓桿跟原型」（預設關閉）：打開後，類別篩選時要連原型一起勾才會出現槓桿型，例如沒勾「債券」，TMF 就不顯示',
  ]},
  {id:108, date:'2026-12-04', items:[
    '預設清單加入半導體、債券、比特幣概念與台積電 ADR 的標的：SMH、USD（兩倍半導體）、TMF（三倍美債）、MSTR Strategy 與 MSTU（兩倍）、TSM 台積電ADR 與 TSMX（兩倍）',
  ]},
  {id:107, date:'2026-12-04', items:[
    '類別「個股-科」「個股-穩」合併改名為「個股」（兩個字，不再縮字型）；你瀏覽器裡原本選的類別篩選會自動對應',
  ]},
  {id:106, date:'2026-12-04', items:[
    '預設清單加入 NVDA 輝達、NVDL（兩倍做多輝達）、TSLA 特斯拉、TSLL（兩倍做多特斯拉），可以對照原型與槓桿的差別',
  ]},
  {id:105, date:'2026-12-04', items:[
    '預設清單加入 009815 大華美國MAG7+（美股七大科技巨頭）、009816 凱基台灣TOP 50（不配息的台灣市值型）',
  ]},
  {id:104, date:'2026-12-04', items:[
    '「最後交易日漲跌」（單日漲跌）也加上排名顏色：最高／最低 1/5 與前三名底色，規則和報酬率欄相同',
  ]},
  {id:103, date:'2026-12-04', items:[
    '說明區補上排名顏色的正負規則（只有正報酬標紅、負報酬標綠）',
  ]},
  {id:102, date:'2026-12-04', items:[
    '排名顏色遵守正負：正報酬才會標紅、負報酬才會標綠（某一年全是正的就不會出現綠色；全是負的就不會出現紅色）',
  ]},
  {id:101, date:'2026-12-04', items:[
    '拿掉中華電那一列的淡綠底色（排名顏色加上去後畫面太亂）',
  ]},
  {id:100, date:'2026-12-04', items:[
    '排名顏色新增選項：範圍可選「整份清單／目前篩選」，可關閉，也可「紅綠對調」（查詢選項裡）。選「目前篩選」時，只在篩選出的列之間排名，例如先篩「市值」類別再看誰最強',
  ]},
  {id:99, date:'2026-12-04', items:[
    '排名底色擴大到前三名：各欄優、劣的前三名都加淡紅／淡綠底色，第一名最深、第二、三名依序變淡',
  ]},
  {id:98, date:'2026-12-04', items:[
    '年化波動度：波動低不是壞事，最低的 1/5 不再標綠色（只保留最高 1/5 的紅色與第一名底色）',
  ]},
  {id:97, date:'2026-12-04', items:[
    '排名顏色再加強：各欄「優、劣的第一名」（最高、最低的那一格）加淡紅／淡綠底色',
  ]},
  {id:96, date:'2026-12-04', items:[
    '報酬率依排名上色：各報酬率欄（各年度、近期）最高的 1/5 標粗體紅色、最低的 1/5 標墨綠色；最大回撤、距 52 週高點只標最差的 1/5（墨綠），距 52 週低點只標最高的 1/5（粗體紅）。每欄用整份清單排名，不受篩選影響',
  ]},
  {id:95, date:'2026-12-04', items:[
    '年化波動度加顏色：整份清單中最高的 1/5 標紅色粗體（波動大），最低的 1/5 標綠色（波動小）',
  ]},
  {id:94, date:'2026-12-03', items:[
    '區域「歐洲」「印度」也有識別色：歐洲＝歐盟旗星星的金黃，印度＝國旗的藏紅花橙',
  ]},
  {id:93, date:'2026-12-03', items:[
    '區域顏色調整：韓國、陸港改用各自國旗的紅（韓國不再用漸層），日本改用勝色（足球代表隊的深靛藍）',
  ]},
  {id:92, date:'2026-12-03', items:[
    '區域「韓國」用紅→藍漸層字（取自太極的紅、藍），匯出圖片同步',
  ]},
  {id:91, date:'2026-12-03', items:[
    '區域標示調整：「日本」只留顏色（紅色粗體），不再加框；只有「全球」保留淡藍圓角標籤',
  ]},
  {id:90, date:'2026-12-03', items:[
    '區域「日本」也改成圓角標籤：白底紅框紅字（取自日本國旗）',
  ]},
  {id:89, date:'2026-12-03', items:[
    '區域「全球」的標籤加大、圓角更圓，並帶一點淡藍色（讓人聯想到地球）',
  ]},
  {id:88, date:'2026-12-03', items:[
    '區域「全球」改成標籤樣式（淺色底＋外框），和其他區域一眼分得開（匯出圖片同步）',
  ]},
  {id:87, date:'2026-12-03', items:[
    '預設清單加入 EWJ iShares日本股票（美股掛牌的日本 ETF，可與 00645 富邦日本對照）',
  ]},
  {id:86, date:'2026-12-03', items:[
    'ETF 名稱寫得完整一點：全世界股票、歐洲股票、南韓股票、美國半導體、標普500指數、1-3／7-10／20年以上美國公債',
  ]},
  {id:85, date:'2026-12-03', items:[
    '內部整理：報酬率頁的程式拆成幾個檔案（功能不變）',
  ]},
  {id:84, date:'2026-12-03', items:[
    '年度報酬率的資料起點改為 2010 年（2010～今年）：更早的年度 Yahoo 與證交所都沒有完整的台股 ETF 資料',
  ]},
  {id:83, date:'2026-12-03', items:[
    '各年度的「年度範圍」改成起點、終點兩個下拉選單（可看任一段年度，例如 2012–2018）；資料往前延長到 2007 年（共 20 年），預設仍是近 3 年',
  ]},
  {id:82, date:'2026-12-03', items:[
    '名稱顯示調整：新增選項「顯示發行商」（預設不勾，只顯示品名，滑鼠移上去仍是全名）；勾選後英文發行商在電腦、平板與品名同一行，手機才分兩行',
  ]},
  {id:81, date:'2026-12-02', items:[
    '移除表格上方「新增代碼、管理我的追蹤清單」連結（從頁首選單的「我的追蹤清單」進入）',
  ]},
  {id:80, date:'2026-12-02', items:[
    '預設清單加入 SOXL Direxion三倍半導體（費城半導體三倍槓桿，與 TQQQ 同為槓桿類）',
  ]},
  {id:79, date:'2026-12-02', items:[
    '預設清單加入費半：費城半導體指數 SOX（價格指數）與 SOXX iShares半導體 ETF，可與 00830 國泰費城半導體對照',
  ]},
  {id:78, date:'2026-12-02', items:[
    '英文開頭的名稱（Vanguard、ProShares、Invesco、iShares）統一兩行顯示：英文（略小）在上、中文品名在下（匯出圖片同步）',
  ]},
  {id:77, date:'2026-12-02', items:[
    '預設清單加入美債 ETF：美股掛牌 SHY（短期）、IEF（中期）、TLT（長期），台股掛牌 00865B 國泰US短期公債、00697B 元大美債7-10、00679B 元大美債20年，新增類別「債券」',
  ]},
  {id:76, date:'2026-12-02', items:[
    '各年度新增「期間總報酬」欄（年度範圍旁勾選，預設不顯示）：所選年度範圍的累積報酬率',
  ]},
  {id:75, date:'2026-12-01', items:[
    '名稱太長時不再以「…」截斷：先縮小一級，還放不下就縮小並折成兩行，換行放在英文與中文之間（匯出圖片同步）',
  ]},
  {id:74, date:'2026-11-30', items:[
    '預設清單加入匯率：美元、日圓對台幣（新類別「匯率」、掛牌市場「外匯」），可看各年度與近期的漲跌（匯率報價顯示 4 位小數）',
  ]},
  {id:73, date:'2026-11-29', items:[
    '預設清單加入歐洲、韓國 ETF：VGK Vanguard歐洲、00709 富邦歐洲、EWY iShares南韓，新增區域「歐洲」「韓國」',
  ]},
  {id:72, date:'2026-11-29', items:[
    'QLD、TQQQ 的名稱也改成中文簡稱；QQQ 改為 Invesco納斯達克100（發行商用英文、品名用中文）',
  ]},
  {id:71, date:'2026-11-29', items:[
    '美股 ETF 名稱改成中文簡稱（Vanguard全美股市、Vanguard標普500 等），不再被截斷',
  ]},
  {id:70, date:'2026-11-29', items:[
    '「2026年成立」「尚未成立」「上市未滿」這類灰色斜體說明字再縮小，並會跟著字體大小按鈕縮放',
  ]},
  {id:69, date:'2026-11-28', items:[
    '新增「VT 前 10 大成份股」頁：VT 與它的前 10 大成份股（蘋果、輝達、微軟、亞馬遜、台積電…）一起比較含息報酬率與風險，並顯示各檔在 VT 的權重（頁首有連結）',
  ]},
  {id:68, date:'2026-11-28', items:[
    '預設清單加入 VTI、VXUS，以及比特幣 BTC（新類別「加密貨幣」，24 小時交易、沒有收盤）',
  ]},
  {id:67, date:'2026-11-28', items:[
    '預設清單加入 VT（Vanguard Total World Stock，全球市值）',
  ]},
  {id:66, date:'2026-11-27', items:[
    '預設清單加入 VOO（Vanguard S&P 500，市值）、SSO（ProShares Ultra S&P500，2 倍槓桿）',
  ]},
  {id:65, date:'2026-11-27', items:[
    '掛牌市場可在上方查詢條件直接勾選（台股／美股／英股），「掛牌市場」欄改為預設不顯示（可從「欄位」叫出）',
  ]},
  {id:64, date:'2026-11-27', items:[
    '新增「掛牌市場」欄（台股／美股／英股），可全部顯示，也能從欄名的篩選只看某幾種（手機預設隱藏，可從「欄位」叫出）',
  ]},
  {id:63, date:'2026-11-27', items:[
    '類別欄：每個類別各有不同的顏色（多類別時每個類別各用自己的顏色），槓桿改為粗體',
  ]},
  {id:62, date:'2026-11-27', items:[
    '類別欄：文字超過兩個字（例如「主動、高息」）時字型縮小一級',
  ]},
  {id:61, date:'2026-11-27', items:[
    '00850 元大臺灣ESG永續、00692 富邦公司治理、00924 復華S&P500成長 的類別改為只有「主題」（不再算市值）',
  ]},
  {id:60, date:'2026-11-27', items:[
    '主動型比較頁新增「匯出圖片」（與報酬率頁相同樣式：排序欄底色與 ▼／▲、說明文字、圖示）',
  ]},
  {id:59, date:'2026-11-27', items:[
    '匯出圖片：排序中的欄名後面加上 ▼（由高到低）或 ▲（由低到高）',
  ]},
  {id:58, date:'2026-11-27', items:[
    '網站程式整理（功能不變），更新後一律載入最新程式',
  ]},
  {id:57, date:'2026-11-27', items:[
    '00632R 元大台灣50反1 的類別只標「反一」',
  ]},
  {id:56, date:'2026-11-27', items:[
    '槓桿型 ETF 的類別只標「槓桿」，不再加「市值」',
  ]},
  {id:55, date:'2026-11-27', items:[
    '2412 中華電的類別加上「高息」（個股-穩、高息）',
  ]},
  {id:54, date:'2026-11-27', items:[
    '類別可以有多個（最多 3 個），例如「主動、高息」「槓桿、市值」；類別篩選可選「任一符合」或「都要符合」',
    '「指數」併入「市值」；0052、0053、00877 改為「主題」；新增「中小」類別',
  ]},
  {id:53, date:'2026-11-27', items:[
    'QQQ 的類別由「市值」改為「指數」',
  ]},
  {id:52, date:'2026-11-27', items:[
    '加入主畫面的 App：iPhone 頂端狀態列改為透明（與頁面融為一體）；Android 改為全螢幕。需刪除主畫面圖示後重新加入才會生效',
  ]},
  {id:51, date:'2026-11-27', items:[
    '預設清單加入印度 ETF：00652 富邦印度（指數）、00653L 富邦印度正2（槓桿），新增區域「印度」',
  ]},
  {id:50, date:'2026-11-27', items:[
    '左上角的全選：點一下全選並打勾，再點一下全部取消；有篩選時以畫面上的列為準，部分勾選時顯示「−」',
  ]},
  {id:49, date:'2026-11-27', items:[
    '主動型比較頁加上「淨值」「折溢價」欄（盤中即時更新）',
  ]},
  {id:48, date:'2026-11-27', items:[
    '預設清單加入日本 ETF：00645 富邦日本（指數）、00640L 富邦日本正2（槓桿）',
  ]},
  {id:47, date:'2026-11-26', items:[
    '現價右邊新增「淨值」「折溢價」欄（台股 ETF，證交所預估淨值，盤中即時更新；手機預設隱藏，可從「欄位」叫出）',
  ]},
  {id:46, date:'2026-11-26', items:[
    '主動型比較頁：排序中的欄位底色加深，基準列也看得出來',
  ]},
  {id:45, date:'2026-11-26', items:[
    '主動型比較頁加上「距52週高點」「距52週低點」欄',
    '台灣報酬指數、加權指數也有風險指標（距52週高低點、最大回撤、波動度）',
  ]},
  {id:44, date:'2026-11-26', items:[
    '新增「距52週低點」欄（現價比近一年最低點高多少），在「距52週高點」旁邊',
  ]},
  {id:43, date:'2026-11-24', items:[
    '「欄位」可以調整欄位順序：按 ↑↓ 往前、往後移，報酬率欄整組移動；「預設順序」可恢復',
  ]},
  {id:42, date:'2026-11-24', items:[
    '新增「主動型比較」頁：主動型 ETF 以同一段期間和台灣報酬指數／0050 比較期間報酬、超額報酬、最大回撤、波動度、報酬回撤比與上市以來報酬，並有走勢比較圖（頁首有連結）',
  ]},
  {id:41, date:'2026-11-17', items:[
    '新增「距52週高點」「近一年／近三年最大回撤」「年化波動度」欄（排在報酬率後面，手機預設隱藏，可從「欄位」叫出；說明見頁面最下方）',
  ]},
  {id:40, date:'2026-11-12', items:[
    '預設清單加入 00632R 元大台灣50反1（新類別「反一」）',
  ]},
  {id:39, date:'2026-11-12', items:[
    '網頁上排序中的欄位底色也略深，和匯出圖片一致',
  ]},
  {id:38, date:'2026-11-11', items:[
    '匯出圖片：排序中的欄位底色略深，標題列註明依哪一欄、由高到低或由低到高排序',
  ]},
  {id:37, date:'2026-11-11', items:[
    '查詢選項加入「成立年度」篩選（起～迄，與表頭成立年度的篩選同步）',
    '手機上查詢選項字體縮小，「年度範圍」不再斷行',
  ]},
  {id:36, date:'2026-11-09', items:[
    '移除「只看勾選」「隱藏勾選」「清除勾選」「全部重設」按鈕（勾選仍可標示列，表頭的勾選框可全選／全不選）',
  ]},
  {id:35, date:'2026-11-09', items:[
    '主頁移除「新增代碼」列，改到「我的追蹤清單」頁新增（主頁保留連結）',
  ]},
  {id:34, date:'2026-11-08', items:[
    '網站更新時通知：開著網頁時每 15 分鐘、回到 App 時自動檢查，有新版本會在下方顯示更新內容，點「更新」即可',
    '排程向證交所／Yahoo 抓資料偶爾失敗時會自動重試，仍失敗則沿用上次資料（修正報酬指數一度「查無資料」）',
  ]},
  {id:33, date:'2026-11-04', items:[
    '預設清單加入 00830 國泰費城半導體（美國／主題）',
  ]},
  {id:32, date:'2026-11-02', items:[
    '加權指數、報酬指數改為盤中即時更新（報酬指數沒有即時值時，依加權指數漲跌估算，現價前加「≈」）',
  ]},
  {id:31, date:'2026-10-30', items:[
    '「除息」右邊新增「今年已除息」欄：今年已除息的每股股息合計（元），可排序、篩選（手機預設隱藏，可從「欄位」叫回）',
  ]},
  {id:30, date:'2026-10-30', items:[
    '台股收盤後不再重複抓台股報價；各市場都收盤時，表格下方改為「收盤資料」，資料時間即收盤時間',
  ]},
  {id:29, date:'2026-10-30', items:[
    '匯出圖片加上綠色標題列（ETF 含息報酬率，副標題為期間、算法、資料日期與篩選條件），右下角加上「股市小樹苗」圖示',
  ]},
  {id:28, date:'2026-10-30', items:[
    '台灣報酬指數、加權指數加上成立年度（2003、1967），用年份篩選時也會正確顯示',
  ]},
  {id:27, date:'2026-10-30', items:[
    '數字欄位的篩選（成立年度、現價、報酬率）改以「≥」「≤」標示範圍，例：成立年度 ≥ 2020',
  ]},
  {id:26, date:'2026-10-30', items:[
    '匯出圖片的檔名加上目前的查詢篩選條件（例：etf-returns-20261030_類別-高息_2026≥10.png）',
  ]},
  {id:25, date:'2026-10-30', items:[
    '只選少數年度時，「各年度含息報酬率（股息不再投入）」標題會換行、算法字小一級，不再把年度欄撐寬',
  ]},
  {id:24, date:'2026-10-30', items:[
    '預設清單加入 8 檔高息 ETF：00940、00915、00934、00946、00900、00701、00731、00730',
  ]},
  {id:23, date:'2026-10-30', items:[
    '主動式 ETF 不再用紫色底色標示（類別欄的紫色字保留）',
  ]},
  {id:22, date:'2026-10-30', items:[
    '預設清單加入 00919（高息）',
  ]},
  {id:21, date:'2026-10-30', items:[
    '用瀏覽器開啟時，分頁標籤也顯示「股市小樹苗」圖示',
  ]},
  {id:20, date:'2026-10-30', items:[
    '台股改用證交所即時報價（延遲約數秒～15 秒）；網頁開著時，台股盤中每分鐘、美股與英股開盤時每 5 分鐘自動更新',
    '表格下方顯示最後一次成功更新的時間與「幾分鐘前」',
    '預設清單加入 QLD、TQQQ（槓桿）；QQQ 類別改為市值',
  ]},
  {id:19, date:'2026-10-29', items:[
    '預設清單加入 00972（區域：日本，類別：高息）；新增代碼的區域選項加入「日本」',
  ]},
  {id:18, date:'2026-10-29', items:[
    '上市未滿一年的 ETF 依配息間隔判斷除息月份：月配顯示「每月」，季配、半年配補齊全年月份',
  ]},
  {id:17, date:'2026-10-29', items:[
    '預設清單加入 22 檔投資台股的主動式 ETF（00982A、00984A、00986A、00987A、00992A～00996A、00998A、00999A、00400A～00408A、00410A、00411A、00415A）',
  ]},
  {id:16, date:'2026-10-28', items:[
    '新增「成立年度」欄（手機預設隱藏，可從「欄位」叫出）',
    '成立前的年度改寫為「2025年成立」（成立前一年）與「尚未成立」（更早）',
    '預設清單加入元大MSCI金融（0055）',
  ]},
  {id:14, date:'2026-10-28', items:[
    '預設清單加入台積電（2330）',
  ]},
  {id:13, date:'2026-10-28', items:[
    '近期報酬率可勾選「今年」，在最前面多一欄今年初至今的報酬率',
  ]},
  {id:12, date:'2026-10-28', items:[
    '「名稱」欄固定在左側，左右捲動時仍看得到是哪一檔',
    '手機預設隱藏「區域、類別、除息」，一打開就看得到報酬率（可從「欄位」叫回）',
  ]},
  {id:11, date:'2026-10-28', items:[
    '表格預設字體縮小一級；標題旁新增「A−／A＋」可自行調整字體大小',
    '近期報酬率的欄名（近一週、近一月…）字體小一級',
  ]},
  {id:10, date:'2026-10-28', items:[
    '名稱欄最寬 9 個字：較長的名稱字體縮小一級，再放不下以「…」結尾（滑鼠移上去可看全名）',
  ]},
  {id:9, date:'2026-10-28', items:[
    '頁面最下方的說明改成分段收合，預設全部收起，點標題展開',
  ]},
  {id:8, date:'2026-10-28', items:[
    '手機也會顯示「安裝 App」按鈕：iPhone、LINE 內開啟等無法直接安裝時，點了會顯示加入主畫面的步驟',
  ]},
  {id:7, date:'2026-10-28', items:[
    '手機最上方狀態列改為和頁面相同的白色，不再出現綠色毛玻璃',
  ]},
  {id:6, date:'2026-10-28', items:[
    '表格下方的資料時間字體再縮小；手機上不再自動放大表格裡的小字',
  ]},
  {id:5, date:'2026-10-28', items:[
    '近期報酬率的近三年、近五年「累積」「年化」改成查詢選項，預設不顯示，畫面不會太寬',
  ]},
  {id:4, date:'2026-10-28', items:[
    '新增「近期」報酬率：近一週、近一月、近三月、近半年、近一年，以及近三年、近五年的累積與年化，可和「各年度」切換',
    '可以加入手機主畫面當成 App 使用；網站有更新時會顯示更新內容',
    '新的「股市小樹苗」App 圖示',
  ]},
  {id:3, date:'2026-10-28', items:[
    '打開網頁時即時抓最新價格，重算現價、漲跌與今年報酬率；表格下方註明即時與排程的更新時間',
    '新增小數位數切換（1 位／2 位），所有數字一起變動、對齊',
    '表頭「區」「類」改為「區域」「類別」；00983A 改列全球',
  ]},
  {id:2, date:'2026-10-17', items:[
    '報酬率算法可切換：股息不再投入（預設）／股息再投入，頁面最下方有兩種算法的說明',
    '新增「匯出圖片」，可把目前的表格存成圖片分享',
  ]},
  {id:1, date:'2026-10-17', items:[
    '表格斑馬紋、篩選鈕縮小移到欄名上方、各年度欄寬一致',
    '查詢選項區可以隱藏（手機預設隱藏）',
  ]},
];

(function () {
  const SEEN = 'etf-seen-version', latest = CHANGELOG[0].id;
  const get = () => { try { return +localStorage.getItem(SEEN) || 0; } catch (e) { return 0; } };
  const set = v => { try { localStorage.setItem(SEEN, String(v)); } catch (e) {} };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

  const css = document.createElement('style');
  css.textContent = `
    .app-mask { position:fixed; inset:0; background:rgba(0,0,0,.35); z-index:100; display:flex; align-items:center; justify-content:center; padding:16px; }
    .app-dlg { background:#fff; border-radius:8px; max-width:440px; width:100%; max-height:80vh; overflow:auto; padding:16px 18px; box-shadow:0 8px 24px rgba(0,0,0,.25); font-size:14px; line-height:1.6; color:#222; }
    .app-dlg h2 { font-size:16px; margin:0 0 8px; color:#2c7a3f; }
    .app-dlg h3 { font-size:13px; margin:10px 0 2px; color:#666; font-weight:normal; }
    .app-dlg ul, .app-dlg ol { margin:0; padding-left:1.3em; }
    .app-dlg p { margin:0 0 8px; }
    .app-dlg .ok { display:block; margin:14px 0 0 auto; padding:5px 16px; border:none; border-radius:4px; background:#2c7a3f; color:#fff; font:inherit; cursor:pointer; }
    .app-bar { position:fixed; left:50%; bottom:calc(16px + env(safe-area-inset-bottom)); transform:translateX(-50%); z-index:90; display:flex; align-items:center; gap:8px; max-width:calc(100% - 32px); box-sizing:border-box; background:#2c7a3f; color:#fff; border-radius:20px; padding:6px 8px 6px 16px; font-size:14px; box-shadow:0 4px 12px rgba(0,0,0,.2); cursor:pointer; white-space:nowrap; }
    .app-bar .txt { overflow:hidden; text-overflow:ellipsis; font-size:13px; opacity:.9; }
    .app-bar button { flex:none; border:none; font:inherit; cursor:pointer; }
    .app-bar .go { background:#fff; color:#2c7a3f; border-radius:14px; padding:2px 12px; font-weight:bold; }
    .app-bar .x { background:none; color:#fff; padding:2px 4px; opacity:.8; }
    .app-btn { padding:1px 8px; border:1px solid #2c7a3f; border-radius:4px; background:#fff; color:#2c7a3f; font:inherit; font-size:12px; font-weight:normal; cursor:pointer; vertical-align:middle; margin-left:8px; }
  `;
  document.head.appendChild(css);

  function showLog(entries, title) {
    const m = document.createElement('div');
    m.className = 'app-mask';
    m.innerHTML = `<div class="app-dlg"><h2>${title}</h2>` +
      entries.map(e => `<h3>${e.date}</h3><ul>${e.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('') +
      `<button class="ok">知道了</button></div>`;
    const close = () => { m.remove(); set(latest); };
    m.addEventListener('click', e => { if (e.target === m || e.target.classList.contains('ok')) close(); });
    document.body.appendChild(m);
  }
  window.showChangelog = () => showLog(CHANGELOG, '更新紀錄');

  // 有新版本：上次看過之後的更新內容。第一次來的人不跳出，只記下目前版本
  const seen = get();
  if (!seen) set(latest);
  else if (seen < latest) showLog(CHANGELOG.filter(e => e.id > seen), '網站更新了');

  // App 開著時網站更新了：回到前景（離開超過 1 分鐘）時、以及開著時每 15 分鐘檢查一次，
  // 有新版本就在下方顯示更新內容，點了重新載入（載入後會顯示完整更新內容）
  async function checkUpdate() {
    if (document.hidden || document.querySelector('.app-bar')) return;
    const txt = await fetch('app.js', {cache:'no-cache'}).then(r => r.ok ? r.text() : '').catch(() => '');
    const items = [];
    for (const m of txt.matchAll(/\{id:(\d+), date:'[^']*', items:\[([\s\S]*?)\]\}/g))
      if (+m[1] > latest) items.push(...[...m[2].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map(x => x[1].replace(/\\(.)/g, '$1')));
    if (!items.length) return;
    const bar = document.createElement('div');
    bar.className = 'app-bar';
    bar.innerHTML = `<b>有新版本</b><span class="txt">${esc(items[0])}${items.length > 1 ? ` 等 ${items.length} 項` : ''}</span>` +
      `<button class="go">更新</button><button class="x" title="稍後">✕</button>`;
    bar.onclick = e => { if (e.target.classList.contains('x')) bar.remove(); else location.reload(); };
    document.body.appendChild(bar);
  }
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (Date.now() - hiddenAt >= 60000) checkUpdate();
  });
  setInterval(checkUpdate, 15 * 60000);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  // 「安裝 App」按鈕：瀏覽器支援就直接跳出安裝（Android／電腦 Chrome），
  // 不支援的（iPhone 所有瀏覽器、LINE 等 App 內建瀏覽器）點了顯示加入主畫面的步驟
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const inApp = /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(ua);
  const isMobile = isIOS || /Android/i.test(ua);
  const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;   // 已從主畫面開啟（Android 為全螢幕）
  let deferred = null;

  function guide() {
    let steps;
    if (inApp) {
      const ext = location.href.split('#')[0] + (location.search ? '&' : '?') + 'openExternalBrowser=1';
      steps = `<p>目前是在 LINE／Facebook 等 App 裡開啟，無法加入主畫面，請先改用${isIOS ? ' Safari' : ' Chrome'} 開啟：</p>
        <p><a class="ok" style="display:inline-block;text-decoration:none" href="${ext}">用瀏覽器開啟</a></p>
        <p>若沒有反應，請點右上角「⋯」選單 →「以其他應用程式開啟」或「在瀏覽器中開啟」，再照下面步驟加入主畫面。</p>`;
    } else steps = '';
    steps += isIOS
      ? `<ol><li>點 Safari 的<b>分享按鈕</b>（方框加向上箭頭；新版 Safari 在網址列旁的「⋯」裡）</li>
          <li>往下找到<b>「加入主畫面」</b></li><li>按右上角<b>「加入」</b>，主畫面就會出現「ETF報酬率」</li></ol>`
      : `<ol><li>點瀏覽器右上角的<b>「⋮」選單</b></li><li>選<b>「安裝應用程式」</b>或<b>「加到主畫面」</b></li>
          <li>按<b>「安裝」</b>，主畫面就會出現「ETF報酬率」</li></ol>`;
    const m = document.createElement('div');
    m.className = 'app-mask';
    m.innerHTML = `<div class="app-dlg"><h2>加入主畫面</h2>${steps}<button class="ok">知道了</button></div>`;
    m.addEventListener('click', e => { if (e.target === m || e.target.tagName === 'BUTTON') m.remove(); });
    document.body.appendChild(m);
  }
  function addButton() {
    const slot = document.querySelector('[data-install]');
    if (!slot || standalone || slot.querySelector('.app-btn')) return;
    const b = document.createElement('button');
    b.className = 'app-btn';
    b.textContent = '安裝 App';
    b.onclick = async () => {
      if (!deferred) return guide();
      deferred.prompt();
      const r = await deferred.userChoice.catch(() => ({}));
      deferred = null;
      if (r.outcome === 'accepted') b.remove();
    };
    slot.appendChild(b);
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; addButton(); });
  window.addEventListener('appinstalled', () => document.querySelectorAll('.app-btn').forEach(b => b.remove()));
  if (isMobile) addButton();   // 手機一律顯示；不支援直接安裝的點了看步驟
})();

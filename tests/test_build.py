"""build.py 的計算測試（不連網）：python -m unittest discover tests
fixtures/calc_cases.json 同時給網頁端測試（web_test.js）用，確保 Python 與瀏覽器的算法一致。"""
import datetime as dt
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import build  # noqa: E402

CASES = json.load(open(os.path.join(HERE, "fixtures", "calc_cases.json"), encoding="utf-8"))


def load(case):
    pts = [(dt.date.fromisoformat(d), c, a) for d, c, a in case["pts"]]
    divs = [(dt.date.fromisoformat(d), v) for d, v in case["divs"]]
    return pts, divs


def close(t, got, want, path=""):
    """巢狀 dict 的數值比對（允許浮點誤差）"""
    if isinstance(want, dict):
        t.assertEqual(set(got), set(want), path)
        for k in want:
            close(t, got[k], want[k], path + "." + k)
    elif isinstance(want, (int, float)):
        t.assertAlmostEqual(got, want, places=9, msg=path)
    else:
        t.assertEqual(got, want, path)


class RiskStats(unittest.TestCase):
    def test_hand_case(self):
        # 高點 120、低點 80、現價 100：距高點 −16.67%、距低點 +25%、近一年最大回撤（120→80）−33.33%
        r = build.risk_stats(*load(CASES["A"]))
        self.assertAlmostEqual(r["hi52"]["s"], -100 / 6, places=9)
        self.assertAlmostEqual(r["lo52"]["s"], 25, places=9)
        self.assertAlmostEqual(r["mdd1"]["v"], -100 / 3, places=9)
        self.assertEqual(r["mdd3"], {"note": "上市未滿"})

    def test_dividend_case(self):
        # 不再投入把高點之後的除息加回：從 3/1（90）到現在（96＋5）＝ +12.22%；再投入用還原價 96 ÷ 85.5 − 1
        r = build.risk_stats(*load(CASES["B"]))
        self.assertAlmostEqual(r["lo52"]["s"], (96 + 5) / 90 * 100 - 100, places=9)
        self.assertAlmostEqual(r["lo52"]["v"], 96 / 85.5 * 100 - 100, places=9)

    def test_vol_ytd(self):
        d = dt.date
        # 去年最後一個交易日（12/30）收盤 100 為起點；今年每天 +1%、−1% 交替，共 12 個日報酬
        pts = [(d(2025, 12, 29), 99.0, 99.0), (d(2025, 12, 30), 100.0, 100.0)]
        px, day = 100.0, d(2026, 1, 2)
        for i in range(12):
            px *= 1.01 if i % 2 == 0 else 0.99
            while day.weekday() >= 5:
                day += dt.timedelta(days=1)
            pts.append((day, px, px)); day += dt.timedelta(days=1)
        rs = [pts[i][2] / pts[i - 1][2] - 1 for i in range(2, len(pts))]
        m = sum(rs) / len(rs)
        want = (sum((x - m) ** 2 for x in rs) / (len(rs) - 1)) ** .5 * 252 ** .5 * 100
        r = build.risk_stats(pts, [])
        self.assertAlmostEqual(r["volYtd"]["v"], want, places=9)
        self.assertEqual(r["volYtd"]["v"], r["volYtd"]["s"])
        # 近一年版本不含「去年最後一天」以前的資料假設：另一個起點，所以上市未滿一年時 vol 是「上市未滿」、volYtd 仍可算
        self.assertEqual(r["vol"], {"note": "上市未滿"})

    def test_vol_ytd_notes(self):
        d = dt.date
        few = [(d(2025, 12, 30), 100.0, 100.0)] + [(d(2026, 1, 2 + i), 100.0 + i, 100.0 + i) for i in range(5)]
        self.assertEqual(build.risk_stats(few, [])["volYtd"], {"note": "樣本不足"})   # 今年才 5 個日報酬
        new_listing = [(d(2026, 1, 1) + dt.timedelta(days=4 + i), 10.0 + i, 10.0 + i) for i in range(30)]
        self.assertEqual(build.risk_stats(new_listing, [])["volYtd"], {"note": "上市未滿"})   # 今年才上市，沒有去年最後一天

    def test_fixture_regression(self):
        for k, case in CASES.items():
            pts, divs = load(case)
            close(self, build.risk_stats(pts, divs), case["expect"]["risk"], k + ".risk")
            close(self, build.recent_returns(pts, divs), case["expect"]["recent"], k + ".recent")


class Splits(unittest.TestCase):
    def test_split_n_picks_common_ratio(self):
        self.assertEqual(build.split_n(8.85), 8)    # 1 拆 8 當天又跌 10%（0053），不能四捨五入成 9
        self.assertEqual(build.split_n(4.02), 4)
        self.assertEqual(build.split_n(1.0), None)
        self.assertEqual(build.split_n(1.3), None)  # 一般大漲跌不是分割
        self.assertAlmostEqual(build.split_n(1 / 4.1), 0.25)   # 合併 4 → 1
        self.assertEqual(build.split_n(7.0), 7)
        self.assertEqual(build.split_n(17.5), None)     # 不接近任何常見比例

    def test_fix_splits_1_for_8_with_gap(self):
        d = dt.date
        pts = [(d(2025, 12, 30), 140.0, 140.0), (d(2025, 12, 31), 140.9, 140.9), (d(2026, 1, 2), 15.9, 15.9), (d(2026, 12, 24), 24.42, 24.42)]
        build.fix_splits(pts, [])
        self.assertAlmostEqual(pts[1][1], 140.9 / 8)
        self.assertAlmostEqual(pts[1][2], 140.9 / 8)
        self.assertAlmostEqual((24.42 / pts[1][1] - 1) * 100, 38.65, places=1)

    def test_apply_splits_uses_event_ratio(self):
        d = dt.date
        mk = lambda: [(d(2025, 12, 31), 140.9, 140.9), (d(2026, 1, 2), 15.9, 15.9), (d(2026, 12, 24), 24.42, 24.42)]
        pts = mk()
        build.fix_splits(pts, [], [(d(2026, 1, 2), 8)])    # 有事件：直接用 8（價格落差 8.86 不影響）
        self.assertAlmostEqual(pts[0][1], 140.9 / 8)
        adj = [(d(2025, 12, 31), 17.61, 17.61), (d(2026, 1, 2), 15.9, 15.9)]
        build.fix_splits(adj, [], [(d(2026, 1, 2), 8)])    # Yahoo 已調整過：落差不像分割，不動
        self.assertEqual(adj[0][1], 17.61)
        # 0052：1 拆 7，Yahoo 事件日期（11/19）比實際價格跳動（11/17）晚兩天，仍要用事件比例調整
        d7 = [(d(2025, 11, 14), 350.0, 350.0), (d(2025, 11, 17), 49.5, 49.5), (d(2025, 11, 18), 50.0, 50.0), (d(2025, 11, 19), 50.5, 50.5)]
        build.fix_splits(d7, [], [(d(2025, 11, 19), 7)])
        self.assertAlmostEqual(d7[0][1], 50.0)
        self.assertAlmostEqual(d7[0][2], 50.0)
        flat = [(d(2018, 10, 17), 100.0, 100.0), (d(2018, 10, 18), 101.0, 101.0)]   # 鴻海：事件「1 拆 0.8」但價格沒有落差
        build.fix_splits(flat, [], [(d(2018, 10, 18), 0.8)])
        self.assertEqual(flat[0][1], 100.0)
        data = {"events": {"splits": {"1": {"date": 1767312000, "numerator": 8, "denominator": 1}}}}
        self.assertEqual(build.yahoo_splits(data, 28800), [(d(2026, 1, 2), 8.0)])

    def test_build_reuses_old_twse_data_on_failure(self):
        row = {"區": "日本", "類": "高息", "代碼": "00972", "名稱": "野村日本動能高息", "除息": "", "Yahoo代號": "", "成立": ""}
        bad = {**row, "symbol": "00972.TW", "date": "2026-12-28", "returns": {"2026": {"v": 0.4, "s": 0.4}}, "stale": "證交所讀取失敗，歷史資料不完整"}
        old = {"00972": {**row, "symbol": "00972.TW", "src": "twse", "date": "2026-12-24", "returns": {"2026": {"v": 29.8, "s": 29.2}}}}
        orig = build.analyze
        build.analyze = lambda r, y, h=None: dict(bad)
        try:
            out = build.build([row], [2026], {}, old, nav=False)["rows"][0]
            none = build.build([row], [2026], {}, {}, nav=False)["rows"][0]
        finally:
            build.analyze = orig
        self.assertEqual(out["returns"]["2026"]["s"], 29.2)         # 沿用上次完整的資料
        self.assertIn("沿用 2026-12-24", out["stale"])
        self.assertEqual(none["returns"]["2026"]["s"], 0.4)          # 沒有上次資料：保留這次的，仍標示異常
        self.assertIn("stale", none)


class Parsing(unittest.TestCase):
    def test_parse_etf_nav(self):
        j = {"a1": [{"msgArray": [
            {"a": "0050", "c": "1,234,567,000", "e": 95.1, "f": 95.3, "g": -0.21, "h": 94.8, "i": "20261126", "j": "13:30:00"},
            {"a": "00981A", "f": "", "h": "22.1", "i": "20261126", "j": "10:00:00"},   # 沒有預估淨值時用前一營業日淨值
            {"a": "X", "f": "", "h": ""},
        ]}]}
        self.assertEqual(build.parse_etf_nav(j), {
            "0050": {"v": 95.3, "prev": 94.8, "d": "20261126", "t": "13:30:00", "u": 1234567000.0},
            "00981A": {"v": 22.1, "prev": 22.1, "d": "20261126", "t": "10:00:00", "u": None},
        })

    def test_simulate_leveraged(self):
        base = {"meta": {"symbol": "VT"}, "timestamp": [0, 86400, 172800, 432000],
                "indicators": {"adjclose": [{"adjclose": [100.0, 101.0, None, 103.02]}]}}
        # 兩倍、利率與費用都 0：每個區間報酬＝2 倍原型報酬（跳過缺值）
        r = build.simulate_leveraged(base, 2, 0, 0)
        v = r["indicators"]["adjclose"][0]["adjclose"]
        self.assertEqual(r["timestamp"], [0, 86400, 432000])
        self.assertAlmostEqual(v[1], 102.0, places=6)                       # +1% → +2%
        self.assertAlmostEqual(v[2], 102.0 * (1 + 2 * (103.02 / 101 - 1)), places=4)
        # 有費用：每天扣 ((2−1)×3% + 0.6%) ÷ 365
        c = build.simulate_leveraged(base, 2, 3, 0.6)["indicators"]["adjclose"][0]["adjclose"]
        self.assertAlmostEqual(c[1], 100 * (1 + 0.02 - 0.036 / 365), places=5)
        self.assertEqual(build.simulate_leveraged({"meta": {}, "timestamp": [0], "indicators": {"adjclose": [{"adjclose": [1.0]}]}}, 2, 0, 0), None)

    def test_real_listed(self):
        d = dt.date
        self.assertEqual(build.real_listed(d(2009, 1, 5), "2003"), None)             # 0050：Yahoo 歷史不足
        self.assertEqual(build.real_listed(d(2009, 1, 5), "2009"), d(2009, 1, 5))   # 成立年相同＝照上市日
        self.assertEqual(build.real_listed(d(2021, 5, 20), ""), d(2021, 5, 20))     # 沒填成立＝照上市日
        self.assertEqual(build.real_listed(None, "2003"), None)

    def test_total_assets(self):
        j = {"quoteResponse": {"result": [
            {"symbol": "QQQ", "totalAssets": 3.0e11, "currency": "USD"},
            {"symbol": "VT", "totalAssets": {"raw": 5.0e10}},
            {"symbol": "AAPL"}, {"symbol": "X", "totalAssets": 0}]}}
        self.assertEqual(build.parse_total_assets(j), {"QQQ": (3.0e11, "USD"), "VT": (5.0e10, "USD")})
        self.assertEqual(build.aum_twd_100m(3.0e11, "USD", {"USD": 32.0}), 96000.0)
        self.assertIsNone(build.aum_twd_100m(1e9, "GBP", {}))

    def test_is_compare_multi_category(self):
        self.assertTrue(build.is_compare({"代碼": "00984A", "類": "主動、高息"}))
        self.assertTrue(build.is_compare({"代碼": "0050", "類": "市值"}))   # 基準
        self.assertFalse(build.is_compare({"代碼": "0056", "類": "高息"}))

    def test_stamp_versions(self):
        html = '<script src="app.js"></script><link rel="stylesheet" href="returns.css?v=old"><script src="nope.js"></script>'
        out = build.stamp_versions(html)
        self.assertRegex(out, r'src="app\.js\?v=[0-9a-f]{8}"')
        self.assertRegex(out, r'href="returns\.css\?v=[0-9a-f]{8}"')
        self.assertNotIn("v=old", out)
        self.assertIn('src="nope.js"', out)   # 不存在的檔案不動


class Crypto(unittest.TestCase):
    def test_market_name_and_text(self):
        for tz in ("UTC", "Etc/UTC"):
            self.assertEqual(build.MARKETS[tz][0], "加密貨幣")
        self.assertIn("加密貨幣", build.MARKET_ORDER)
        txt = build.market_text({"market": "加密貨幣", "city": "UTC", "ts": 1793000000, "closed": False, "off": 0})
        self.assertIn("24 小時", txt)   # 沒有收盤，不寫盤中／收盤
        self.assertNotIn("盤中", txt)
        self.assertNotIn("收盤", txt)
        self.assertIn("收盤", build.market_text({"market": "台股", "city": "台北", "ts": 1793000000, "closed": True, "off": 28800}))

    def test_vol_uses_365_for_daily_series(self):
        # 案例 D：每天都有價（含週末）→ 年化用 365；股票案例 C（只有交易日）仍用 252
        pts, divs = load(CASES["D"])
        end = pts[-1][0]
        start_t = build.add_months(end, -12)
        si = max(i for i, p in enumerate(pts) if p[0] <= start_t)
        rs = [pts[i][2] / pts[i - 1][2] - 1 for i in range(si + 1, len(pts))]
        mean = sum(rs) / len(rs)
        sd = (sum((x - mean) ** 2 for x in rs) / (len(rs) - 1)) ** .5
        self.assertAlmostEqual(build.risk_stats(pts, divs)["vol"]["v"], sd * 365 ** .5 * 100, places=9)
        pts_c, divs_c = load(CASES["C"])
        self.assertLess(build.risk_stats(pts_c, divs_c)["vol"]["v"], 30)   # 股票維持 √252（C 約 18.7%）


class Forex(unittest.TestCase):
    def test_currency_is_forex_market(self):
        meta = {"instrumentType": "CURRENCY", "exchangeTimezoneName": "Europe/London", "gmtoffset": 0,
                "regularMarketTime": 1793000000}
        m = build.market_time(meta)
        self.assertEqual(m["market"], "外匯")   # 不是英股
        self.assertIn("外匯", build.MARKET_ORDER)
        self.assertIn("24 小時", build.market_text(m))
        self.assertNotIn("收盤", build.market_text(m))
        self.assertEqual(build.market_time({**meta, "instrumentType": "ETF"})["market"], "英股")


class Years(unittest.TestCase):
    def test_default_20_years(self):
        ys = build.get_years()
        self.assertEqual(len(ys), 20)
        self.assertEqual(ys, sorted(ys, reverse=True))
        self.assertEqual(ys[0] - ys[-1], 19)


class Years(unittest.TestCase):
    def test_default_years_start_2008(self):
        ys = build.get_years()
        self.assertEqual(ys[-1], 2008)
        self.assertEqual(ys[0], dt.date.today().year)
        self.assertEqual(ys, sorted(ys, reverse=True))
        self.assertEqual(len(ys), ys[0] - 2008 + 1)
        self.assertEqual(len(build.get_years(5)), 5)


class Pages(unittest.TestCase):
    def test_vt_top10_list(self):
        page = next(p for p in build.PAGES if p["out"] == "vt.html")
        rows, note = build.load_page_rows(page)
        self.assertEqual(rows[0]["代碼"], "VT")                  # VT 本身第一筆（基準）
        self.assertEqual(len(rows), 11)                          # VT＋前 10 大
        codes = [r["代碼"] for r in rows]
        self.assertEqual(len(codes), len(set(codes)), "代碼重複")
        w = [r["wt"] for r in rows[1:]]
        self.assertEqual(w, sorted(w, reverse=True), "權重要由大到小")
        self.assertTrue(all(0 < x < 10 for x in w) and rows[0]["wt"] == 100)
        self.assertTrue(note["asOf"] and note["source"] and note["text"])
        known = {"市值", "個股"}
        self.assertTrue(all(r["類"] in known and r["區"] in {"美國", "台灣", "全球"} and r["名稱"] for r in rows))

    def test_pages_output_and_nav(self):
        # 兩頁各自的設定、導覽連結（不含自己）、骨架資料（第一次建立時）
        years = build.get_years()
        for page in build.PAGES:
            payload = build.skeleton_payload(page, years)
            self.assertTrue(all(r["error"] == "尚未更新" for r in payload["rows"]))
        vt = next(p for p in build.PAGES if p["out"] == "vt.html")
        html = open(build.page_path(vt), encoding="utf-8").read()
        self.assertIn("<title>VT 前 10 大成份股</title>", html)
        self.assertNotIn('href="vt.html" class="home sub"', html)         # 不連到自己
        self.assertIn('href="returns.html" class="home sub"', html)
        self.assertRegex(html, r'src="returns\.js\?v=[0-9a-f]{8}"')
        self.assertIn('"key": "etf-state-vt"', html)
        main = open(build.page_path(build.PAGES[0]), encoding="utf-8").read()
        self.assertIn('"key": "etf-state"', main)
        self.assertIn('href="vt.html" class="home sub"', main)


class StocksCsv(unittest.TestCase):
    def test_categories(self):
        rows = build.load_rows()
        known = {"主動", "市值", "高息", "主題", "槓桿", "反一", "金融", "動能", "中小", "加密貨幣", "匯率", "債券",
                 "個股", "報酬指數", "加權指數"}
        codes = [r["代碼"] for r in rows]
        self.assertEqual(len(codes), len(set(codes)), "代碼重複")
        for r in rows:
            tags = r["類"].split("、")
            self.assertTrue(1 <= len(tags) <= 3, r["代碼"])
            self.assertLessEqual(set(tags), known, r["代碼"])
            self.assertTrue(r["名稱"], r["代碼"] + " 名稱空白")
            if tags[0] in ("槓桿", "反一"):   # 槓桿／反一的第二個類別一律是原型（「槓桿跟原型」篩選要靠它）
                self.assertEqual(len(tags), 2, r["代碼"] + " 槓桿型要有原型")
                self.assertIn(tags[1], {"市值", "主題", "個股", "債券"}, r["代碼"])


class Compare(unittest.TestCase):
    def test_build_compare_alignment(self):
        d = dt.date
        series = {
            "0050": ([(d(2026, 1, 5), 100, 100), (d(2026, 1, 6), 101, 101), (d(2026, 1, 8), 102, 102)], [],
                     {"名稱": "元大台灣50", "類": "市值", "since": "2003", "nav": None}),
            "00999A": ([(d(2026, 1, 6), 10, 9.5), (d(2026, 1, 8), 10.5, 10.5)], [(d(2026, 1, 7), 0.5)],
                       {"名稱": "主動", "類": "主動、高息", "since": "2026-01-06", "nav": {"v": 10.4}}),
        }
        c = build.build_compare(series, [(d(2026, 1, 5), 50000), (d(2026, 1, 8), 50500)])
        self.assertEqual(c["dates"], ["2026-01-05", "2026-01-06", "2026-01-08"])
        f = {x["代碼"]: x for x in c["funds"]}
        self.assertEqual(f["00999A"]["o"], 1)
        self.assertEqual(f["00999A"]["c"], [10, 10.5])
        self.assertEqual(f["00999A"]["d"], [[2, 0.5]])          # 1/7 除息對到下一個交易日 1/8
        self.assertEqual(c["bench"]["IR0001"]["v"], [50000, 50000, 50500])   # 缺的日子沿用前一天


if __name__ == "__main__":
    unittest.main()

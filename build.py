"""讀取 stocks.csv，從 Yahoo Finance / 證交所抓資料，計算各年度含息報酬率，輸出 returns.html。
已結束年度的報酬率記在 history.json，之後只重算今年。

用法:  python build.py            (預設抓 2008 年到今年，網頁用「起點／終點」兩個選單選要看哪幾年)
       python build.py --years 8
       python build.py --full      (忽略 history.json，全部重算)
"""
import argparse
import hashlib
import math
import calendar
import csv
import datetime as dt
import json
import os
import re
import time
import http.cookiejar
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from twse import TWSE_INDEX, twse_month, twse_series

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "Mozilla/5.0"}


def simulate_leveraged(base, lev, fin_pct, fee_pct):
    """用原型的每日還原價報酬模擬「每日重設 lev 倍」的總報酬指數（起點 100，不配息）：
    每日報酬 = lev × 原型報酬 − 費用（((lev−1) × 借貸利率 + 管理費) ÷ 365 × 與前一筆相隔的日曆日）。
    回傳與 Yahoo chart 同結構的 dict，讓後面的報酬率、風險計算照舊使用。"""
    ts = base["timestamp"]
    adj = base["indicators"]["adjclose"][0]["adjclose"]
    pts = [(t, a) for t, a in zip(ts, adj) if a]
    if len(pts) < 2:
        return None
    level, out_t, out_v = 100.0, [pts[0][0]], [100.0]
    for (t0, a0), (t1, a1) in zip(pts, pts[1:]):
        cost = ((lev - 1) * fin_pct + fee_pct) / 100 * (t1 - t0) / 86400 / 365
        level *= max(1 + lev * (a1 / a0 - 1) - cost, 0)
        out_t.append(t1)
        out_v.append(round(level, 6))
    meta = dict(base["meta"], exchangeTimezoneName="SIM", instrumentType="ETF", regularMarketPrice=out_v[-1],
                firstTradeDate=out_t[0], chartPreviousClose=out_v[-2])
    return {"meta": meta, "timestamp": out_t, "indicators": {"quote": [{"close": out_v}], "adjclose": [{"adjclose": out_v}]}, "events": {}}


def fetch_chart(symbol, start_year=None, period1=None):
    m = re.fullmatch(r"SIM:([A-Za-z0-9.^=\-]+):([\d.]+):([\d.]+):([\d.]+)", symbol or "", re.I)
    if m:   # 模擬標的（如 SIM:VT:2:3:0.6＝VT 的 2 倍、借貸利率 3%、管理費 0.6%）
        base = fetch_chart(m.group(1), start_year, period1)
        return simulate_leveraged(base, float(m.group(2)), float(m.group(3)), float(m.group(4))) if base else None
    p1 = period1 or int(dt.datetime(start_year - 1, 12, 1).timestamp())
    p2 = int(dt.datetime.now().timestamp()) + 86400
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/%s"
           "?period1=%d&period2=%d&interval=1d&events=div%%7Csplit" % (symbol, p1, p2))
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        res = json.load(r)["chart"]["result"]
    if not res or not res[0].get("timestamp"):
        return None
    return res[0]


def prev_close(symbol):
    if str(symbol).upper().startswith("SIM:"):
        return None
    url = "https://query1.finance.yahoo.com/v8/finance/chart/%s?range=1d&interval=1d" % symbol
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
            return json.load(r)["chart"]["result"][0]["meta"].get("chartPreviousClose")
    except Exception:
        return None


MARKETS = {"Asia/Taipei": ("台股", "台北"), "America/New_York": ("美股", "紐約"),
           "Europe/London": ("英股", "倫敦"),
           "UTC": ("加密貨幣", "UTC"), "Etc/UTC": ("加密貨幣", "UTC"),
           "SIM": ("模擬", "模擬")}   # 比特幣等（Yahoo 的 XXX-USD），24 小時交易
TPE = dt.timezone(dt.timedelta(hours=8))


def market_time(meta):
    """回傳 (市場, 資料時間 UTC timestamp, 是否收盤, 當地時區名, 當地 gmtoffset)。
    已收盤 → 以該交易日收盤時間為準；盤中 → 以最後成交時間為準。"""
    tz = meta.get("exchangeTimezoneName", "")
    name, city = MARKETS.get(tz, (meta.get("fullExchangeName", tz), tz))
    if meta.get("instrumentType") == "CURRENCY":   # 匯率（Yahoo 的 XXXTWD=X）：交易所時區是倫敦，但不是英股
        name, city = "外匯", "倫敦"
    off = meta.get("gmtoffset", 0)
    rmt = meta.get("regularMarketTime")
    reg = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
    now = dt.datetime.now(dt.timezone.utc).timestamp()
    if not rmt or not reg:
        return {"market": name, "city": city, "ts": rmt, "closed": True, "off": off}
    is_open = reg["start"] <= now < reg["end"]
    if is_open:
        ts = rmt
    else:
        # 最後成交日的收盤時間（收盤時刻取自交易時段）
        close_tod = (reg["end"] + off) % 86400
        ts = (rmt + off) // 86400 * 86400 + close_tod - off
        if ts > rmt + 3600 * 12:  # 異常（例如半日市），退回最後成交時間
            ts = rmt
    return {"market": name, "city": city, "ts": ts, "closed": not is_open, "off": off}


def utc_date(ts):
    """timestamp（已加上當地時差）→ 日期；取代即將淘汰的 datetime.utcfromtimestamp"""
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).date()


def fmt_ts(ts, off):
    return dt.datetime.fromtimestamp(ts, dt.timezone(dt.timedelta(seconds=off))).strftime("%Y/%m/%d %H:%M")


def yahoo_symbols(row):
    if row.get("Yahoo代號"):
        return [row["Yahoo代號"]]
    code = row["代碼"]
    if re.fullmatch(r"\d{4,6}[A-Z]?", code):  # 台股代碼（含追蹤海外的 ETF）
        return [code + ".TW", code + ".TWO"]
    return [code]


# ---- 歷史報酬率快取 history.json：已結束年度的報酬率不會再變，算過就記下來 ----
HIST_PATH = os.path.join(HERE, "history.json")


def load_hist(path=HIST_PATH):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_hist(hist, path=HIST_PATH):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(hist, f, ensure_ascii=False, indent=1, sort_keys=True)


def hist_key(row):
    return row["代碼"] + ("|" + row["Yahoo代號"] if row.get("Yahoo代號") else "")


def real_listed(listed, since):
    """資料起點晚於查詢範圍時會被當成上市日；若清單的「成立」年早於它（如 0050 成立 2003、Yahoo 歷史從 2009 起），
    表示只是 Yahoo 歷史不足，不是新上市：不顯示「某年成立」「尚未成立」。"""
    s = str(since or "").strip()[:4]
    if listed and s.isdigit() and int(s) < listed.year:
        return None
    return listed


def year_returns(years, end_of, listed, first_val, simple=None):
    """end_of(y) → 該年最後一筆（還原）值或 None；listed 為上市日（期間內上市才有）。
    simple = (close_of, div_of, first_close)：另算股息不再投入的報酬率
    （年底收盤 + 當年除息合計 − 前一年底收盤）÷ 前一年底收盤，存在 "s"。"""
    rets = {}
    for y in years:
        end, prev = end_of(y), end_of(y - 1)
        if end is None:
            if listed and listed.year == y + 1:
                rets[str(y)] = {"note": "%d年成立" % listed.year}
            elif listed and listed.year > y:
                rets[str(y)] = {"note": "尚未成立"}
            continue
        if prev is None:  # 當年上市：從第一筆收盤算起
            rets[str(y)] = {"v": (end / first_val - 1) * 100, "partial": True}
        else:
            rets[str(y)] = {"v": (end / prev - 1) * 100}
        if simple:
            close_of, div_of, first_close = simple
            base = close_of(y - 1) if prev is not None else first_close
            if base:
                rets[str(y)]["s"] = ((close_of(y) + div_of(y)) / base - 1) * 100
    return rets


# 近期報酬率：以最新收盤日往回推日曆日，起點取該日（或之前最後一個交易日）收盤
PERIODS = [("w1", 0, 7), ("m1", 1, 0), ("m3", 3, 0), ("m6", 6, 0), ("y1", 12, 0), ("y2", 24, 0), ("y3", 36, 0), ("y5", 60, 0), ("y10", 120, 0)]


def add_months(d, n):
    y, m = divmod(d.month - 1 + n, 12)
    y, m = d.year + y, m + 1
    return dt.date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def period_target(end, months, days):
    return end - dt.timedelta(days=days) if days else add_months(end, -months)


def recent_returns(pts, divs):
    """pts = [(date, close, adjclose)] 依日期排序；divs = [(除息日, 金額)]。
    回傳 {期間: {"v": 再投入, "s": 不再投入}}，資料不足（上市未滿）為 {"note": "上市未滿"}。"""
    end_d, end_c, end_a = pts[-1]
    out = {}
    for k, months, days in PERIODS:
        t = period_target(end_d, months, days)
        start = None
        for p in pts:
            if p[0] > t:
                break
            start = p
        if start is None:
            out[k] = {"note": "上市未滿"}
            continue
        div = sum(v for d, v in divs if start[0] < d <= end_d)
        out[k] = {"v": (end_a / start[2] - 1) * 100, "s": ((end_c + div) / start[1] - 1) * 100}
    return out



# ---- 主動型比較頁（compare.html）：主動型 ETF 與基準（0050、台灣報酬指數）的每日資料 ----
COMPARE_START = dt.date(2024, 11, 1)
COMPARE_PATH = os.path.join(HERE, "compare.json")
COMPARE_BENCH = ["0050"]


def is_compare(row):
    return "主動" in (row.get("類") or "").split("、") or row["代碼"] in COMPARE_BENCH


def index_daily(code, start, hist):
    """證交所指數（IR0001／IX0001）每日收盤 [(date, 值)]，從 start 起；已結束的月份記在 history.json。"""
    ep, col = TWSE_INDEX[code]
    cache = hist.setdefault("_irdaily" if code == "IR0001" else "_daily_" + code, {})
    today = dt.date.today()
    out, y, m = [], start.year, start.month
    while (y, m) <= (today.year, today.month):
        key = "%04d-%02d" % (y, m)
        rows = cache.get(key)
        if rows is None:
            try:
                rows = [(d.isoformat(), v) for d, v in twse_month(ep, col, y, m)]
            except Exception as e:
                print("%s 每日指數 %s 讀取失敗 %s" % (code, key, e))
                break
            if (y, m) < (today.year, today.month) and rows:
                cache[key] = rows
        out += [(dt.date.fromisoformat(d), v) for d, v in rows]
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return [p for p in out if p[0] >= start]


def ir_daily(hist):
    return index_daily("IR0001", COMPARE_START, hist)


def build_compare(series, ir):
    """series {代碼: (pts, divs, meta)} → compare.json 的內容。所有標的對齊同一組交易日（缺的日子沿用前一天），
    c＝收盤、a＝還原價，o＝第一筆在 dates 的位置，d＝[[除息日位置, 金額]]。"""
    dates = sorted({p[0] for pts, _, _ in series.values() for p in pts})
    if not dates:
        return None
    pos = {d: i for i, d in enumerate(dates)}

    def fill(pairs):   # [(date, 值)] → 從第一筆起每個交易日的值（缺的沿用前一天）
        vals = dict(pairs)
        o = next(i for i, d in enumerate(dates) if d >= pairs[0][0])
        arr, last = [], None
        for d in dates[o:]:
            last = vals.get(d, last)
            arr.append(last)
        return o, arr

    funds = []
    for code, (pts, divs, meta) in series.items():
        if not pts:
            continue
        o, c = fill([(d, round(cl, 4)) for d, cl, _ in pts])
        _, a = fill([(d, round(ad, 4)) for d, _, ad in pts])
        dv = [[next((i for i in range(o, len(dates)) if dates[i] >= d), len(dates) - 1), round(v, 6)]
              for d, v in divs if d > pts[0][0]]
        funds.append({"代碼": code, **meta, "o": o, "c": c, "a": a, "d": dv})
    bench = {}
    ir = [p for p in ir if p[0] <= dates[-1]]
    if ir:
        o, v = fill([(d, round(x, 2)) for d, x in ir])
        bench["IR0001"] = {"名稱": "台灣報酬指數", "o": o, "v": v}
    return {"updated": dt.datetime.now(TPE).strftime("%Y/%m/%d %H:%M"),
            "dates": [d.isoformat() for d in dates], "funds": funds, "bench": bench}


RISK_WINDOWS = [("hi52", 12), ("lo52", 12), ("mdd1", 12), ("mdd3", 36), ("vol", 12), ("volYtd", 0)]   # volYtd：年初至今（起點是去年最後一個交易日），月數不用


def risk_stats(pts, divs, keys=None):
    """風險指標（起點規則與近期報酬率相同；上市時間比期間短為「上市未滿」）：
    hi52＝距 52 週高點、lo52＝距 52 週低點（現價比最低點高多少）、mdd1／mdd3＝近一年／三年最大回撤、vol＝近一年年化波動度、
    volYtd＝今年（年初至今，起點為去年最後一個交易日；今年的日報酬少於 10 筆為「樣本不足」）年化波動度，單位 %。
    再投入（v）用還原價；不再投入（s）從高點 i 到 j 的跌幅＝（j 收盤＋i 之後的除息合計）÷ i 收盤 − 1。
    波動度用每日還原價報酬（除息日也已含息），兩種算法相同。"""
    end_d = pts[-1][0]
    cd, acc, k = [], 0.0, 0
    ds = sorted(divs)
    for d, _, _ in pts:   # cd[i]：pts[0] 之後到第 i 天的除息累計
        while k < len(ds) and ds[k][0] <= d:
            if ds[k][0] > pts[0][0]:
                acc += ds[k][1]
            k += 1
        cd.append(acc)
    out = {}
    for key, months in RISK_WINDOWS:
        if keys and key not in keys:
            continue
        t = dt.date(end_d.year - 1, 12, 31) if key == "volYtd" else add_months(end_d, -months)
        si = None
        for i, p in enumerate(pts):
            if p[0] > t:
                break
            si = i
        if si is None:
            out[key] = {"note": "上市未滿"}
            continue
        idx = range(si, len(pts))
        if key in ("vol", "volYtd"):
            rs = [pts[i][2] / pts[i - 1][2] - 1 for i in idx if i > si]
            if key == "volYtd" and len(rs) < 10:   # 年初才幾天，波動度不準
                out[key] = {"note": "樣本不足"}
                continue
            m = sum(rs) / len(rs)
            # 年化：每年交易日數 252；每天都有價的（加密貨幣，每年約 365 筆）用 365
            yrs = (pts[-1][0] - pts[si][0]).days / 365.25
            per_year = 365 if len(rs) / yrs > 300 else 252
            sd = (sum((x - m) ** 2 for x in rs) / (len(rs) - 1)) ** .5 * per_year ** .5 * 100
            out[key] = {"v": sd, "s": sd}
            continue
        dd_s = lambda i, j: (pts[j][1] + cd[j] - cd[i]) / pts[i][1] - 1
        if key == "hi52":
            n = len(pts) - 1
            out[key] = {"v": (pts[n][2] / max(pts[i][2] for i in idx) - 1) * 100,
                        "s": min(dd_s(i, n) for i in idx) * 100}
        elif key == "lo52":   # 從近一年任一天到現在的漲幅取最大（＝離最低點多遠）
            n = len(pts) - 1
            out[key] = {"v": (pts[n][2] / min(pts[i][2] for i in idx) - 1) * 100,
                        "s": max(dd_s(i, n) for i in idx) * 100}
        else:
            peak, mv = 0, 0
            for j in idx:
                peak = max(peak, pts[j][2])
                mv = min(mv, pts[j][2] / peak - 1)
            ms = min(min(dd_s(i, j) for i in range(si, j + 1)) for j in idx)
            out[key] = {"v": mv * 100, "s": ms * 100}
    return out


SPLIT_WINDOW = 10   # Yahoo 分割事件日期與實際價格跳動可能差幾個交易日
SPLIT_RATIOS = [2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 50, 100]   # 常見的分割比例（合併為其倒數）


def split_n(r):
    """前一日價格 ÷ 當日價格 r → 分割比例（拆 n 股為 n，合併 1/n）；不像分割回傳 None。
    分割當天常同時有漲跌（例如 1 拆 8 又跌 10%，r≈8.9），所以取最接近的常見比例，不能直接四捨五入。"""
    if not (r > 1.6 or r < 0.6):
        return None
    k = r if r > 1 else 1 / r
    n = min(SPLIT_RATIOS, key=lambda x: abs(k / x - 1))
    if abs(k / n - 1) >= 0.12:
        return None
    return n if r > 1 else 1 / n


def yahoo_splits(data, off, code=""):
    """Yahoo 日K資料附的分割事件 → [(生效日, 比例)]（1 拆 8＝8、合併 4 → 1＝0.25），依日期排序。"""
    out = []
    for ev in ((data.get("events") or {}).get("splits") or {}).values():
        num, den = ev.get("numerator"), ev.get("denominator")
        if num and den:
            out.append((utc_date(ev["date"] + off), num / den))
    if out:
        print("%s：Yahoo 分割事件 %s" % (code, "、".join("%s 1 拆 %.4g" % (d, r) for d, r in sorted(out))))
    return sorted(out)


def apply_splits(pts, divs, splits):
    """依 Yahoo 的分割事件調整：事件日期前後幾個交易日內，價格落差接近事件比例（且比「沒變動」更接近）的那天，
    表示這段歷史沒被調整，就用事件的真實比例（不是由價格推算）把更早的價格、還原價與配息金額調整過來；已調整過的不動。
    Yahoo 的事件日期有時和實際價格跳動差幾天，所以在 ±SPLIT_WINDOW 個交易日內找。"""
    def unadjusted(r, ratio):   # 價格落差 r 比「沒變動」更接近事件比例，且差距在 30% 內
        return abs(r / ratio - 1) < 0.3 and abs(math.log(r / ratio)) < abs(math.log(r))

    def jump(k, col, ratio):   # 第 k 天相對前一天的價格落差（只算像分割的）
        r = pts[k - 1][col] / pts[k][col]
        return abs(math.log(r)) if unadjusted(r, ratio) else 0

    for d, ratio in splits:
        i0 = next((k for k, p in enumerate(pts) if p[0] >= d), None)
        if not i0:
            continue
        near = range(max(1, i0 - SPLIT_WINDOW), min(len(pts), i0 + SPLIT_WINDOW + 1))
        i = max(near, key=lambda k: jump(k, 2, ratio), default=None)
        if i and jump(i, 2, ratio):
            pts[:i] = [(x, c, a / ratio) for x, c, a in pts[:i]]
        i = max(near, key=lambda k: jump(k, 1, ratio), default=None)
        if i and jump(i, 1, ratio):
            pts[:i] = [(x, c / ratio, a) for x, c, a in pts[:i]]
            divs = [(x, v / ratio if x < pts[i][0] else v) for x, v in divs]
    return divs


def fix_splits(pts, divs, splits=()):
    """分割調整：有 Yahoo 的分割事件就用事件的比例（apply_splits）；事件沒涵蓋、價格卻單日變動 >40% 的，
    才退回推算（台股單日漲跌幅有限制，視為分割/合併，比例取最接近的常見值）並印出提醒。
    就地調整 pts（還原價、收盤價），回傳配息金額同樣調整後的 divs。"""
    divs = apply_splits(pts, divs, splits)
    for i in range(len(pts) - 1, 0, -1):
        n = split_n(pts[i - 1][2] / pts[i][2])
        if n:
            print("  分割事件缺漏，依價格推算 %s 拆 %.4g（調整還原價）" % (pts[i][0], n))
            pts[:i] = [(d, c, a / n) for d, c, a in pts[:i]]
        n = split_n(pts[i - 1][1] / pts[i][1])  # 收盤價與當時的配息金額同樣調整
        if n:
            print("  分割事件缺漏，依價格推算 %s 拆 %.4g（調整收盤價）" % (pts[i][0], n))
            pts[:i] = [(d, c / n, a) for d, c, a in pts[:i]]
            divs = [(d, v / n if d < pts[i][0] else v) for d, v in divs]
    return divs


def append_latest_bar(pts, data, off):
    """Yahoo 有時缺最後一根日K（例如除息日當天）：用最新成交價補上（就地修改 pts），期間除息一併計入還原價。"""
    meta = data["meta"]
    rmt, last_px = meta.get("regularMarketTime"), meta.get("regularMarketPrice")
    if rmt and last_px:
        d_now = utc_date(rmt + off)
        d_last, c_last, a_last = pts[-1]
        if d_now > d_last:
            div = sum(ev["amount"] for ev in (data.get("events") or {}).get("dividends", {}).values()
                      if d_last < utc_date(ev["date"] + off) <= d_now)
            pts.append((d_now, last_px, a_last * (last_px + div) / c_last))


def chart_info(row, data, off, symbol, splits):
    """由 Yahoo 日K資料取出的列資訊：分割事件、代號、市場時間、名稱、成立日。
    成立日：stocks.csv「成立」欄優先（Yahoo 台股資料最早只到 2000／2008 年，較舊的標的需手動填），否則用 Yahoo 最早交易日。"""
    meta, out = data["meta"], {}
    if splits:
        out["splits"] = [[d.isoformat(), r] for d, r in splits]   # Yahoo 的分割事件（日期、比例）
    out["symbol"] = symbol
    out["_market"] = market_time(meta)
    out["_yname"] = meta.get("shortName") or meta.get("longName")
    if row.get("成立"):
        out["since"] = row["成立"]
    elif meta.get("firstTradeDate"):
        out["since"] = utc_date(meta["firstTradeDate"] + off).isoformat()
    return out


def analyze(row, years, hist=None):
    hist = {} if hist is None else hist
    key = hist_key(row)
    cached = hist.get(key) or {}
    done = cached.get("returns", {})
    sy = str(row.get("成立") or "").strip()[:4]
    if sy.isdigit():   # 清單有填成立年：從成立年起的「某年成立／尚未成立」備註是舊的誤判（Yahoo 歷史不足），丟掉重算
        done = {y: v for y, v in done.items() if not ("note" in v and int(y) >= int(sy))}
    missing = [y for y in years[1:] if str(y) not in done]
    if (row.get("Yahoo代號") or "").upper().startswith("TWSE:"):
        return analyze_twse(row, years, hist, key, cached, missing)
    # 舊記錄沒有「股息不再投入」報酬率（s）的年度也要重算
    missing = [y for y in years[1:] if str(y) not in done or ("v" in done[str(y)] and "s" not in done[str(y)])]

    # 有缺的年度才抓更早的資料；否則抓近五年多（近期報酬率最長五年 + 今年報酬 + 除息月份）
    recent = int(dt.datetime.now().timestamp()) - (10 * 366 + 20) * 86400
    p1 = min(int(dt.datetime(min(missing) - 1, 12, 1).timestamp()), recent) if missing else recent
    data, symbol = None, None
    for s in yahoo_symbols(row):
        try:
            data = fetch_chart(s, period1=p1)
        except Exception:
            data = None
        if data:
            symbol = s
            break
    out = dict(row)
    if not data:
        out["error"] = "查無資料"
        return out

    off = data["meta"].get("gmtoffset", 28800)
    closes = data["indicators"]["quote"][0]["close"]
    adj = data["indicators"]["adjclose"][0]["adjclose"]
    pts = []  # (date, close, adjclose)
    for t, c, a in zip(data["timestamp"], closes, adj):
        if c is not None and a is not None:
            pts.append((utc_date(t + off), c, a))
    if not pts:
        out["error"] = "查無資料"
        return out
    divs = sorted((utc_date(ev["date"] + off), ev["amount"])
                  for ev in (data.get("events") or {}).get("dividends", {}).values())

    splits = yahoo_splits(data, off, row["代碼"])
    divs = fix_splits(pts, divs, splits)

    meta = data["meta"]
    append_latest_bar(pts, data, off)

    # Yahoo 偶爾缺台股新上市標的的歷史日K（最早交易日比資料起點早一週以上，且不是查詢範圍造成的）：
    # 改用證交所每日收盤價與除息紀錄
    ftd = meta.get("firstTradeDate")
    if ftd and symbol.endswith(".TW"):
        fd = utc_date(ftd + off)
        if fd > dt.date.fromtimestamp(p1) + dt.timedelta(days=7) and (pts[0][0] - fd).days > 7:
            try:
                tp, td = twse_series(row["代碼"], fd)
            except Exception as e:
                tp, td = [], []
                out["stale"] = "證交所讀取失敗，歷史資料不完整"   # build() 有上次的證交所資料就沿用；網頁在名稱旁顯示紅色驚嘆號
                print("%s：證交所資料讀取失敗 %s" % (row["代碼"], e))
            if len(tp) > len(pts):
                print("%s：Yahoo 缺歷史資料，改用證交所（%s 起 %d 筆、除息 %d 次）" % (row["代碼"], tp[0][0], len(tp), len(td)))
                pts, divs = tp, td
                out["src"] = "twse"

    out.update(chart_info(row, data, off, symbol, splits))
    out["price"] = data["meta"].get("regularMarketPrice", pts[-1][1])
    prev = prev_close(symbol)
    out["chg"] = (out["price"] / prev - 1) * 100 if prev else None
    out["date"] = pts[-1][0].isoformat()

    # 成立日：資料起點晚於查詢範圍起點，視為該日上市（範圍比上次更早時重新判斷）
    first = pts[0][0]
    if not cached or (missing and min(missing) < cached.get("from", 9999)):
        listed = first if first > dt.date(years[-1] - 1, 12, 31) else None
        frm = years[-1]
    else:
        listed = dt.date.fromisoformat(cached["listed"]) if cached.get("listed") else None
        frm = cached.get("from", years[-1])
    listed = real_listed(listed, row.get("成立"))
    out["listed"] = listed.isoformat() if listed else None

    def last_adj(year):
        v = [a for d, _, a in pts if d.year == year]
        return v[-1] if v else None

    def last_close(year):
        v = [c for d, c, _ in pts if d.year == year]
        return v[-1] if v else None

    def div_sum(year):  # 當年除息合計（以除息日歸年，資料起點後才算）
        return sum(v for d, v in divs if d.year == year and pts[0][0] < d <= pts[-1][0])

    new = year_returns([years[0]] + missing, last_adj, listed, pts[0][2], (last_close, div_sum, pts[0][1]))
    out["returns"] = {str(y): (new.get(str(y)) or done.get(str(y))) for y in years
                      if new.get(str(y)) or done.get(str(y))}
    # 只記錄已結束、且資料已跨到下一年的年度（避免年底最後一根日K尚未到位）
    settled = {y: v for y, v in new.items() if int(y) < years[0] and pts[-1][0] > dt.date(int(y), 12, 31)}
    hist[key] = {"listed": out["listed"], "from": frm,
                 "returns": {y: v for y, v in {**done, **settled}.items() if int(y) >= years[-1]}}   # 資料起點以前的年度不留
    out["recent"] = recent_returns(pts, divs)
    out["risk"] = risk_stats(pts, divs)
    # 今年已除息：今年除息日已過的每股股息合計（元）
    out["divYtd"] = round(sum(v for d, v in divs if d.year == years[0] and d <= pts[-1][0]), 3)

    # 除息月份：近一年的除息事件
    if not row.get("除息"):
        cutoff = pts[-1][0] - dt.timedelta(days=380)
        ds = [d for d, _ in divs if d >= cutoff]
        out["除息"] = div_months(ds, young=pts[0][0] > cutoff)
    if is_compare(row):   # 主動型比較頁用的每日資料（build 取出後寫入 compare.json，不放進 returns.html）
        out["_series"] = ([p for p in pts if p[0] >= COMPARE_START], [dv for dv in divs if dv[0] >= COMPARE_START])
    return out


def div_months(ds, young):
    """近一年的除息日 → 「每月」或月份清單。young＝上市未滿一年：除息次數還不夠，依間隔推算
    （間隔約 1 個月＝每月；固定 3／6 個月＝季配／半年配，補齊整年的月份）。"""
    months = sorted({d.month for d in ds})
    if len(months) >= 9:
        return "每月"
    idx = sorted({d.year * 12 + d.month - 1 for d in ds})
    if young and len(idx) >= 2:
        gaps = {b - a for a, b in zip(idx, idx[1:])}
        span = idx[-1] - idx[0] + 1
        if len(idx) >= 3 and max(gaps) <= 2 and len(idx) >= span * 0.75:
            return "每月"
        if len(gaps) == 1 and gaps.pop() in (3, 6):
            step = idx[1] - idx[0]
            return ",".join(str(m) for m in sorted({(idx[0] + k * step) % 12 + 1 for k in range(12 // step)}))
    return ",".join(str(m) for m in months) if months else "無"


def analyze_twse(row, years, hist, key, cached, missing):
    out = dict(row)
    code = row["Yahoo代號"].split(":", 1)[1].upper()
    if code not in TWSE_INDEX:
        out["error"] = "不支援的指數"
        return out
    ep, col = TWSE_INDEX[code]
    today = dt.date.today()
    try:
        cur = twse_month(ep, col, today.year, today.month)
        if len(cur) < 2:
            pm = (today.replace(day=1) - dt.timedelta(days=1))
            cur = twse_month(ep, col, pm.year, pm.month) + cur
    except Exception as e:
        print("%s：證交所指數讀取失敗 %s" % (code, e))
        cur = []
    if not cur:
        out["error"] = "查無資料"
        return out

    last_d, last_v = cur[-1]
    ends = dict(cached.get("ends", {}))  # 年底收盤值

    def end_of(y):
        if y == years[0]:
            return last_v
        if str(y) not in ends:
            try:
                dec = twse_month(ep, col, y, 12)
            except Exception:
                return None
            if not dec:
                return None
            ends[str(y)] = dec[-1][1]
        return ends[str(y)]

    done = cached.get("returns", {})
    new = year_returns([years[0]] + missing, end_of, None, None)
    out["returns"] = {str(y): (new.get(str(y)) or done.get(str(y))) for y in years
                      if new.get(str(y)) or done.get(str(y))}
    settled = {y: v for y, v in new.items() if int(y) < years[0]}
    hist[key] = {"listed": None, "from": years[-1], "returns": {**done, **settled},
                 "ends": {y: v for y, v in ends.items() if int(y) < years[0]}}

    # 近期報酬率：取各期間起點（該日或之前最後一個交易日）的指數值；指數無另外配息，v 與 s 相同
    months = {(last_d.year, last_d.month): cur}

    def month(y, m):
        if (y, m) not in months:
            try:
                months[(y, m)] = twse_month(ep, col, y, m)
            except Exception:
                months[(y, m)] = None
        return months[(y, m)]

    def value_on(t):
        for y, m in ((t.year, t.month), (add_months(t, -1).year, add_months(t, -1).month)):
            recs = [v for d, v in (month(y, m) or []) if d <= t]
            if recs:
                return recs[-1]
        return None

    out["recent"] = {}
    for k, mo, days in PERIODS:
        start = value_on(period_target(last_d, mo, days))
        r = (last_v / start - 1) * 100 if start else None
        out["recent"][k] = {"v": r, "s": r} if r is not None else {"note": "無資料"}

    close_ts = int(dt.datetime(last_d.year, last_d.month, last_d.day, 13, 30, tzinfo=TPE).timestamp())
    out.update({
        "symbol": code, "price": last_v, "chg": (last_v / cur[-2][1] - 1) * 100,
        "since": row.get("成立") or None,   # 指數的編製起始年，填在 stocks.csv「成立」欄
        "date": last_d.isoformat(), "listed": None, "除息": row.get("除息") or "無",
        "_market": {"market": "台股", "city": "台北", "ts": close_ts, "closed": True, "off": 28800},
        "_yname": row.get("名稱"),
    })
    # 風險指標（距 52 週高低點、最大回撤、波動度）：用每日指數，近三年回撤要抓三年多
    try:
        ser = index_daily(code, add_months(today.replace(day=1), -37), hist)
        if len(ser) > 20:
            out["risk"] = risk_stats([(d, v, v) for d, v in ser], [])
    except Exception as e:
        print("%s 風險指標計算失敗 %s" % (code, e))
    return out


FIRST_YEAR = 2008   # 資料起點：Yahoo 台股 ETF 歷史多半從 2008／2009 年起；證交所逐日資料只提供到 2010 年，所以 2010 年以前只有 Yahoo 有歷史的標的才有（證交所指數沒有）
DEFAULT_YEARS = dt.date.today().year - FIRST_YEAR + 1   # 2008 年到今年
CSV_PATH = os.path.join(HERE, "stocks.csv")
CSV_FIELDS = ["區", "類", "代碼", "名稱", "除息", "Yahoo代號", "成立"]
MARKET_ORDER = ["台股", "美股", "英股", "外匯", "加密貨幣", "模擬"]


def get_years(n=DEFAULT_YEARS):
    this_year = dt.date.today().year
    return [this_year - i for i in range(n)]


def load_rows(path=CSV_PATH):
    with open(path, encoding="utf-8-sig") as f:
        return [r for r in csv.DictReader(f) if r.get("代碼")]


# ---- 頁面：同一套網頁程式（template.html＋returns*.js）產生多個頁面，各自一份清單 ----
# out＝輸出檔；src＝清單（None＝stocks.csv，否則為 JSON）；key＝瀏覽器狀態 key；custom＝是否套用「我的追蹤清單」；
# sort＝預設排序欄；weight＝有「VT 權重」欄；file＝匯出圖片檔名前綴
PAGES = [
    {"out": "returns.html", "src": None, "title": "各年度含息報酬率", "nav": "各年度含息報酬率", "key": "etf-state",
     "custom": True, "sort": None, "weight": False, "file": "etf-returns", "exportTitle": "ETF 含息報酬率"},
    {"out": "vt.html", "src": "vt_top10.json", "title": "VT 前 10 大成份股", "nav": "VT 前 10 大", "key": "etf-state-vt",
     "custom": False, "sort": "wt", "weight": True, "file": "vt-top10", "exportTitle": "VT 與前 10 大成份股"},
]
NAVS = [("returns.html", "各年度含息報酬率"), ("watchlist.html", "我的追蹤清單"), ("compare.html", "主動型比較"), ("vt.html", "VT 前 10 大")]


def load_page_rows(page):
    """頁面的清單列。JSON 清單的「權重」放進 wt；回傳 (rows, note)。"""
    if not page["src"]:
        return load_rows(), None
    with open(os.path.join(HERE, page["src"]), encoding="utf-8") as f:
        j = json.load(f)
    rows = []
    for it in j["items"]:
        r = {k: "" for k in CSV_FIELDS}
        r.update({k: it[k] for k in it if k in CSV_FIELDS})
        r["wt"] = it.get("權重")
        rows.append(r)
    return rows, {"asOf": j.get("asOf"), "source": j.get("source"), "text": j.get("note")}


def page_path(page):
    return os.path.join(HERE, page["out"])


def skeleton_payload(page, years):
    """還沒有資料的頁面（第一次建立時）：只有清單，每列標示尚未更新，下次排程後補上。"""
    rows, note = load_page_rows(page)
    rows = [{**r, "error": "尚未更新"} for r in rows]
    return {"years": years, "updated": "—", "markets": {}, "marketOrder": MARKET_ORDER, "rows": rows, "note": note}


def save_rows(rows, path=CSV_PATH):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, CSV_FIELDS, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def market_text(m):
    state = "24 小時" if m["market"] in ("加密貨幣", "外匯") else "收盤" if m["closed"] else "盤中"   # 加密貨幣、外匯沒有收盤
    txt = "%s %s %s" % (m["market"], fmt_ts(m["ts"], m["off"]), state)
    if m["off"] != 28800:
        txt += "（%s時間，台北 %s）" % (m["city"], fmt_ts(m["ts"], 28800))
    return txt


def finish_row(r, markets):
    """把 analyze 的市場資訊轉成 r["mkt"]，並更新 markets {名稱: {ts, text}}（取最新）。"""
    r.pop("_yname", None)
    m = r.pop("_market", None)
    if not m or not m["ts"]:
        return
    r["mkt"] = m["market"]
    cur = markets.get(m["market"])
    if not cur or m["ts"] > cur["ts"]:
        markets[m["market"]] = {"ts": m["ts"], "text": market_text(m)}


def build(rows, years, hist=None, old=None, nav=True):
    with ThreadPoolExecutor(8) as ex:
        results = list(ex.map(lambda r: analyze(r, years, hist), rows))
    markets = {}
    for i, r in enumerate(results):
        # 這次抓不到（資料來源暫時失敗）而上次有資料：沿用上次的資料，清單欄位以這次為準
        o = (old or {}).get(r["代碼"])
        if r.get("error") and o and not o.get("error"):
            print("%s：%s，沿用上次資料（%s）" % (r["代碼"], r["error"], o.get("date")))
            r = results[i] = {**o, **{k: r[k] for k in CSV_FIELDS if r.get(k)}}
        if r.get("stale") and o and not o.get("error") and o.get("src") == "twse":   # 補歷史的證交所讀取失敗：沿用上次完整的資料
            print("%s：%s，沿用上次資料（%s）" % (r["代碼"], r["stale"], o.get("date")))
            r = results[i] = {**o, **{k: r[k] for k in CSV_FIELDS if r.get(k)}, "stale": "證交所讀取失敗，沿用 %s 的資料" % o.get("date")}
        if r.get("成立") and not r.get("since"):   # 查無資料時也顯示清單填的成立年
            r["since"] = r["成立"]
        # 名稱留空：台股用證交所中文簡稱，否則用 Yahoo 名稱
        if not r.get("名稱"):
            r["名稱"] = (re.fullmatch(r"\d{4,6}[A-Z]?", r["代碼"]) and tw_name(r["代碼"])) or r.get("_yname") or r["代碼"]
        finish_row(r, markets)
    navs = etf_nav() if nav else {}   # 台股 ETF 淨值（盤中為預估淨值）；網頁盤中再經資料代理 /etfnav 更新
    for r in results:
        if r["代碼"] in navs and re.search(r"\.TWO?$", r.get("symbol") or ""):
            r["nav"] = navs[r["代碼"]]
    if nav:   # 美、英股 ETF 的規模（Yahoo totalAssets，換算成億元台幣；每次排程更新）
        foreign = {r["symbol"]: r for r in results if r.get("symbol") and r.get("mkt") in ("美股", "英股")
                   and not re.search(r"\.TWO?$", r["symbol"]) and not r.get("error")}
        tas = fetch_total_assets(set(foreign))
        rates = {}
        for ccy in {c for _, c in tas.values() if c != "TWD"}:
            rates[ccy] = prev_close("TWD=X" if ccy == "USD" else "%sTWD=X" % ccy)
        for sym, (ta, ccy) in tas.items():
            v = aum_twd_100m(ta, ccy, rates)
            if v:
                foreign[sym]["aumX"] = v
        print("美、英股 ETF 規模 %d / %d 檔（匯率 %s）" % (sum(1 for r in foreign.values() if "aumX" in r), len(foreign), rates))
    series = {}
    for r in results:   # 主動型比較頁的每日資料另外輸出
        sr = r.pop("_series", None)
        if sr and not r.get("error"):
            series[r["代碼"]] = sr + ({"名稱": r["名稱"], "類": r.get("類"), "since": r.get("since"), "nav": r.get("nav")},)
    return {
        "_series": series,
        "years": years,
        "updated": dt.datetime.now(TPE).strftime("%Y/%m/%d %H:%M"),
        "markets": markets,
        "marketOrder": MARKET_ORDER,
        "rows": results,
    }


STATIC_PAGES = ["index.html", "watchlist.html", "compare.html"]   # 不經 template 產生、但也要加版本號的頁面


def stamp_versions(html):
    """把本站 .js／.css 的引用加上內容雜湊（xxx.js?v=1a2b3c4d），檔案改了瀏覽器就會抓新的，不會用到快取的舊程式。"""
    def ver(m):
        p = os.path.join(HERE, m.group(2))
        if not os.path.exists(p):
            return m.group(0)
        with open(p, "rb") as f:
            h = hashlib.sha1(f.read()).hexdigest()[:8]
        return '%s="%s?v=%s"' % (m.group(1), m.group(2), h)
    return re.sub(r'(src|href)="([\w.-]+\.(?:js|css))(?:\?v=\w+)?"', ver, html)


def write_html(payload, page=None):
    page = page or PAGES[0]
    with open(os.path.join(HERE, "template.html"), encoding="utf-8") as f:
        html = f.read()
    nav = "".join('<a href="%s" class="home sub">%s</a>' % (h, t) for h, t in NAVS if h != page["out"])
    html = html.replace("/*TITLE*/", page["title"]).replace("/*NAV*/", nav)
    cfg = {k: page[k] for k in ("key", "custom", "sort", "weight", "file", "exportTitle")}
    html = html.replace("/*PAGE*/null", json.dumps(cfg, ensure_ascii=False))
    html = html.replace("/*DATA*/null", json.dumps(payload, ensure_ascii=False))
    # 資料代理網址：環境變數 PROXY_URL 或 proxy.txt
    proxy = os.environ.get("PROXY_URL", "")
    ptxt = os.path.join(HERE, "proxy.txt")
    if not proxy and os.path.exists(ptxt):
        proxy = open(ptxt, encoding="utf-8").read().strip()
    html = html.replace("/*PROXY*/''", json.dumps(proxy.rstrip("/")))
    with open(page_path(page), "w", encoding="utf-8") as f:
        f.write(stamp_versions(html))
    for name in STATIC_PAGES:   # 其他頁面的版本號一併更新
        p = os.path.join(HERE, name)
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                old = f.read()
            new = stamp_versions(old)
            if new != old:
                with open(p, "w", encoding="utf-8") as f:
                    f.write(new)


ETF_NAV_URL = "https://mis.twse.com.tw/stock/data/all_etf.txt"


def parse_etf_nav(j):
    """證交所「ETF 即時預估淨值」JSON → {代碼: {"v": 淨值, "prev": 前一營業日淨值, "d": 日期, "t": 時間}}。
    依介接規格：a＝代碼、f＝預估淨值、h＝前一營業日淨值、i／j＝資料日期／時間、c＝發行受益權單位數（u，規模＝u × 淨值）；外層結構不固定，逐層找有 a 與 f 的物件。"""
    out = {}

    def num(x):
        try:
            v = float(str(x).replace(",", ""))
            return v if v > 0 else None
        except (TypeError, ValueError):
            return None

    def walk(o):
        if isinstance(o, list):
            for x in o:
                walk(x)
        elif isinstance(o, dict):
            if "a" in o and "f" in o and not isinstance(o["a"], (list, dict)):
                nav, prev = num(o.get("f")), num(o.get("h"))
                if nav or prev:
                    out[str(o["a"]).strip()] = {"v": nav or prev, "prev": prev, "d": o.get("i") or "", "t": o.get("j") or "", "u": num(o.get("c"))}
                return
            for x in o.values():
                walk(x)
    walk(j)
    return out


def etf_nav():
    try:
        with urllib.request.urlopen(urllib.request.Request(ETF_NAV_URL, headers=UA), timeout=30) as r:
            j = json.loads(r.read().decode("utf-8-sig"))
    except Exception as e:
        print("ETF 預估淨值讀取失敗 %s" % e)
        return {}
    navs = parse_etf_nav(j)
    sample = json.dumps(j, ensure_ascii=False)[:600]
    print("ETF 預估淨值 %d 檔；原始資料開頭：%s" % (len(navs), sample))
    return navs


def parse_total_assets(j):
    """Yahoo v7 quote JSON → {代號: (資產規模, 幣別)}；沒有 totalAssets 的略過（股票、指數、匯率，或 Yahoo 沒資料的 ETF）。"""
    out = {}
    for q in ((j or {}).get("quoteResponse") or {}).get("result") or []:
        ta = q.get("totalAssets")
        if isinstance(ta, dict):
            ta = ta.get("raw")
        if isinstance(ta, (int, float)) and ta > 0 and q.get("symbol"):
            out[q["symbol"]] = (float(ta), q.get("currency") or "USD")
    return out


def fetch_total_assets(symbols):
    """美、英股 ETF 的基金規模（Yahoo quote 的 totalAssets，需要 cookie＋crumb；失敗就回空，網頁該欄留白）。"""
    if not symbols:
        return {}
    try:
        op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        op.addheaders = list(UA.items())
        try:
            op.open("https://fc.yahoo.com", timeout=30).read()
        except Exception:
            pass   # 這個網址常回 404，但 cookie 已設好
        crumb = op.open("https://query1.finance.yahoo.com/v1/test/getcrumb", timeout=30).read().decode()
        out = {}
        syms = sorted(symbols)
        for i in range(0, len(syms), 40):
            url = ("https://query1.finance.yahoo.com/v7/finance/quote?symbols=%s&fields=totalAssets,currency&crumb=%s"
                   % (",".join(syms[i:i + 40]), urllib.parse.quote(crumb)))
            out.update(parse_total_assets(json.load(op.open(url, timeout=30))))
        return out
    except Exception as e:
        print("Yahoo 基金規模讀取失敗 %s" % e)
        return {}


def aum_twd_100m(amount, ccy, rates):
    """原幣規模 → 億元台幣；rates＝{幣別: 兌台幣匯率}，沒有匯率就回 None。"""
    rate = 1.0 if ccy == "TWD" else rates.get(ccy)
    return round(amount * rate / 1e8, 1) if rate else None


def tw_name(code):
    """從證交所查中文簡稱（上市 tse / 上櫃 otc）。"""
    for ex in ("tse", "otc"):
        url = "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=%s_%s.tw" % (ex, code)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=15) as r:
                for x in json.load(r).get("msgArray", []):
                    if x.get("n"):
                        return x["n"]
        except Exception:
            pass
    return None


def read_page_data(page):
    """頁面現有的資料 payload；沒有或讀不到回傳 None。"""
    try:
        with open(page_path(page), encoding="utf-8") as f:
            m = re.search(r"const DATA = (\{.*?\});\n", f.read(), re.S)
        return json.loads(m.group(1))
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--years", type=int, default=DEFAULT_YEARS, help="抓取年數(含今年)，預設從 2008 年起")
    ap.add_argument("--csv", default=CSV_PATH, help="報酬率頁的清單")
    ap.add_argument("--full", action="store_true", help="忽略 history.json，全部重算")
    ap.add_argument("--html-only", action="store_true", help="不抓資料，只用各頁現有的資料重新產生頁面（改了 template.html 或 js／css 後執行）")
    args = ap.parse_args()
    years = get_years(args.years)

    if args.html_only:
        for page in PAGES:
            payload = read_page_data(page) or skeleton_payload(page, years)
            write_html(payload, page)
            print("已重新產生", page["out"])
        return

    hist = {} if args.full else load_hist()
    for page in PAGES:
        main_page = page is PAGES[0]
        rows, note = (load_rows(args.csv), None) if main_page else load_page_rows(page)
        old = {r["代碼"]: r for r in (read_page_data(page) or {}).get("rows", [])}
        payload = build(rows, years, hist, old, nav=main_page)
        series = payload.pop("_series")
        if note:
            payload["note"] = note
        if main_page:
            cmp = build_compare(series, ir_daily(hist)) if series else None
            if cmp:
                with open(COMPARE_PATH, "w", encoding="utf-8") as f:
                    json.dump(cmp, f, ensure_ascii=False, separators=(",", ":"))
                print("已輸出 %s（%d 檔、%d 個交易日、基準 %s）" % (COMPARE_PATH, len(cmp["funds"]), len(cmp["dates"]), "、".join(cmp["bench"]) or "無"))
        for r in payload["rows"]:
            print("%-8s %-12s %s" % (r["代碼"], r["名稱"], r.get("error", "OK")))
        for m in payload["markets"].values():
            print(m["text"])
        write_html(payload, page)
        print("已輸出", page["out"])
    save_hist(hist)


if __name__ == "__main__":
    main()

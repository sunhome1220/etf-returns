"""證交所資料讀取（build.py 使用）：指數每日值（加權、報酬指數）與上市個股／ETF 的每日收盤、除息。
證交所有流量限制：所有請求共用一把鎖、間隔呼叫，失敗時重試。"""
import datetime as dt
import json
import re
import threading
import time
import urllib.request

UA = {"User-Agent": "Mozilla/5.0"}

# ---- 證交所指數（stocks.csv 的 Yahoo代號 填 TWSE:IR0001 / TWSE:IX0001）----
TWSE_INDEX = {
    "IR0001": ("MFI94U", 1),        # 發行量加權股價報酬指數（含息）
    "IX0001": ("MI_5MINS_HIST", 4),  # 發行量加權股價指數（收盤）
}
_twse_lock = threading.Lock()


def twse_month(ep, col, y, m):
    """某月每日指數 [(date, value)]；證交所有流量限制，序列化並間隔呼叫。"""
    j = twse_get("https://www.twse.com.tw/rwd/zh/TAIEX/%s?date=%04d%02d01&response=json" % (ep, y, m))
    out = []
    for rec in j.get("data") or []:
        ry, rm, rd = (int(x) for x in rec[0].split("/"))
        out.append((dt.date(ry + 1911, rm, rd), float(rec[col].replace(",", ""))))
    return out


def twse_json(path, **qs):
    """證交所 rwd API；有流量限制，與指數查詢共用鎖並間隔呼叫。"""
    return twse_get("https://www.twse.com.tw/rwd/zh/%s?%s&response=json" % (path, "&".join("%s=%s" % kv for kv in qs.items())))


def twse_get(url, tries=3):
    """證交所 rwd API：序列化並間隔呼叫；偶發失敗（逾時、流量限制）時等幾秒重試。"""
    for i in range(tries):
        try:
            with _twse_lock:
                time.sleep(1)
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                    return json.load(r)
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(3 * (i + 1))


def roc_date(s):
    """民國日期（115/07/17 或 115年07月17日）→ date"""
    y, m, d = (int(x) for x in re.findall(r"\d+", s)[:3])
    return dt.date(y + 1911, m, d)


def twse_series(code, start):
    """證交所上市個股／ETF 從 start 起的每日收盤與除息 → (pts, divs)。
    pts = [(date, 收盤, 還原價)]，還原價依除息自行計算（除息前的價格乘上 1 − 息值 ÷ 前一日收盤）。"""
    closes = {}
    y, m, today = start.year, start.month, dt.date.today()
    while (y, m) <= (today.year, today.month):
        j = twse_json("afterTrading/STOCK_DAY", date="%04d%02d01" % (y, m), stockNo=code)
        fields = j.get("fields") or []
        ci = fields.index("收盤價") if "收盤價" in fields else 6
        for rec in j.get("data") or []:
            try:
                closes[roc_date(rec[0])] = float(rec[ci].replace(",", ""))
            except (ValueError, IndexError):
                pass   # 停牌等沒有收盤價的日子
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    days = sorted(d for d in closes if d >= start)
    if not days:
        return [], []

    divs = []
    j = twse_json("exRight/TWT49U", startDate=start.strftime("%Y%m%d"), endDate=today.strftime("%Y%m%d"))
    fields = j.get("fields") or []
    if {"資料日期", "股票代號", "權值+息值"} <= set(fields):
        di, ki, vi = fields.index("資料日期"), fields.index("股票代號"), fields.index("權值+息值")
        for rec in j.get("data") or []:
            if str(rec[ki]).strip() == code:
                try:
                    divs.append((roc_date(rec[di]), float(str(rec[vi]).replace(",", ""))))
                except ValueError:
                    pass
    divs.sort()

    pts, factor = [], 1.0
    for d in reversed(days):
        pts.append((d, closes[d], closes[d] * factor))
        for dd, v in divs:   # 這天就是除息日：更早的價格要乘上除息調整係數
            if dd == d:
                prev = [x for x in days if x < d]
                if prev:
                    factor *= 1 - v / closes[prev[-1]]
    pts.reverse()
    return pts, divs

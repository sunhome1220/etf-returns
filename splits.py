"""股票分割／反分割的歷史價格調整（build.py 使用）。
已確認的分割寫在 splits.json（發生後不會再變）；Yahoo 的事件只用來發現清單沒有的新分割，不用價格推算。"""
import datetime as dt
import json
import math
import os

SPLIT_WINDOW = 10   # Yahoo 分割事件日期與實際價格跳動可能差幾個交易日
SPLITS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "splits.json")


def load_splits(path=SPLITS_PATH):
    """已確認的分割／反分割 {代碼: [(價格跳動日, 比例)]}（比例：1 拆 8＝8、7 合 1＝1/7）。發生後不會再變，
    排程以它為準調整歷史價格，不用價格推算；Yahoo 出現清單沒有的新事件時才提醒（新增請見 CLAUDE.md）。"""
    try:
        with open(path, encoding="utf-8") as f:
            raw = json.load(f)
    except FileNotFoundError:
        return {}
    # 每筆：[日期, 比例, 備註（可省略，給人看）]；"_ignore" ＝ {代碼: [Yahoo 事件日期]}，Yahoo 有事件但不是分割的（例如 2317 的 1 拆 0.8）
    return {code: sorted((dt.date.fromisoformat(it[0]), float(it[1])) for it in items) for code, items in raw.items() if code != "_ignore"}


def load_ignore(path=SPLITS_PATH):
    try:
        with open(path, encoding="utf-8") as f:
            raw = json.load(f).get("_ignore") or {}
    except FileNotFoundError:
        return {}
    return {code: {dt.date.fromisoformat(d) for d in days} for code, days in raw.items()}


SPLITS = load_splits()
IGNORE = load_ignore()


def split_n(r):
    """前一日價格 ÷ 當日價格 r 是否大到像分割（單日變動 >40%）；只用來提醒「清單沒有的疑似分割」，不用來調整。"""
    return r > 1.6 or r < 0.6


def yahoo_splits(data, off):
    """Yahoo 日K資料附的分割事件 → [(生效日, 比例)]（1 拆 8＝8、合併 4 → 1＝0.25），依日期排序。"""
    out = []
    for ev in ((data.get("events") or {}).get("splits") or {}).values():
        num, den = ev.get("numerator"), ev.get("denominator")
        if num and den:
            out.append((dt.datetime.fromtimestamp(ev["date"] + off, dt.timezone.utc).date(), num / den))
    return sorted(out)


def unadjusted(r, ratio):
    """價格落差 r（前一日 ÷ 當日）比「沒變動」更接近分割比例，且差距在 30% 內：這段歷史沒被調整過。"""
    return abs(r / ratio - 1) < 0.3 and abs(math.log(r / ratio)) < abs(math.log(r))


def adjust_at(pts, divs, i, ratio):
    """在第 i 天（分割後第一天）以 ratio 調整更早的價格：收盤價、還原價各自檢查（Yahoo 常只調整其中一種），
    收盤價調整時當時的配息金額一併調整。Yahoo 已調整過的不動。就地修改 pts，回傳 divs。"""
    if unadjusted(pts[i - 1][2] / pts[i][2], ratio):
        print("  調整 %s 1 拆 %.4g：還原價落差 %.3f" % (pts[i][0], ratio, pts[i - 1][2] / pts[i][2]))
        pts[:i] = [(x, c, a / ratio) for x, c, a in pts[:i]]
    if unadjusted(pts[i - 1][1] / pts[i][1], ratio):
        print("  調整 %s 1 拆 %.4g：收盤價落差 %.3f" % (pts[i][0], ratio, pts[i - 1][1] / pts[i][1]))
        pts[:i] = [(x, c / ratio, a) for x, c, a in pts[:i]]
        divs = [(x, v / ratio if x < pts[i][0] else v) for x, v in divs]
    return divs


def find_jump(pts, d, ratio):
    """Yahoo 事件日 d 前後 SPLIT_WINDOW 個交易日內，價格落差最像分割的那一天的位置；找不到回傳 None。"""
    i0 = next((k for k, p in enumerate(pts) if p[0] >= d), None)
    if i0 is None:
        return None
    best, bi = 0, None
    for k in range(max(1, i0 - SPLIT_WINDOW), min(len(pts), i0 + SPLIT_WINDOW + 1)):
        for col in (1, 2):
            r = pts[k - 1][col] / pts[k][col]
            if unadjusted(r, ratio) and abs(math.log(r)) > best:
                best, bi = abs(math.log(r)), k
    return bi


def fix_splits(pts, divs, events=(), known=(), code=""):
    """分割調整：已確認清單 known（splits.json）照登記的日期與比例調整；Yahoo 的事件 events 若清單沒有，
    在事件日前後找價格跳動並用事件的比例調整，同時印出提醒（核對後請加進 splits.json）。
    不再用價格推算：調整後仍有單日變動 >40% 的，只印出警告。
    就地調整 pts，回傳 (配息金額同樣調整後的 divs, 這檔的分割清單 [(日期, 比例)]，供顯示)。"""
    shown = list(known)
    for d, ratio in known:
        i = next((k for k, p in enumerate(pts) if p[0] >= d), None)
        if i:
            divs = adjust_at(pts, divs, i, ratio)
    for d, ratio in events:
        if d in IGNORE.get(code, ()):
            continue
        if any(abs(math.log(ratio / kr)) < 0.01 and abs((d - kd).days) <= 20 for kd, kr in known):
            continue   # 清單已有
        i = find_jump(pts, d, ratio)
        if i is None:
            print("%s：Yahoo 分割事件 %s 1 拆 %.4g：價格沒有對應的落差（Yahoo 已調整），請核對後加進 splits.json" % (code, d, ratio))
            shown.append((d, ratio))
            continue
        divs = adjust_at(pts, divs, i, ratio)
        print("%s：Yahoo 新分割事件 %s 1 拆 %.4g → 價格跳動日 %s，已調整，請核對後加進 splits.json" % (code, d, ratio, pts[i][0]))
        shown.append((pts[i][0], ratio))
    for i in range(1, len(pts)):
        if split_n(pts[i - 1][1] / pts[i][1]) or split_n(pts[i - 1][2] / pts[i][2]):
            print("%s：%s 價格單日變動超過 40%%，疑似分割但清單沒有，未調整，請核對" % (code, pts[i][0]))
    return divs, sorted(shown)

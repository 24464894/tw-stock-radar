"""進階技術指標與 K 線型態。

跟 site/js/ta.js 是同一套公式，tests/test_ta.py 會比對兩邊結果一致。
輸入都是同樣長度的 list；算不出來的位置是 None。
"""

from __future__ import annotations

from typing import Sequence

from .indicators import sma

Num = float | None


def boll(closes: Sequence[float], n: int = 20, mult: float = 2.0):
    """布林通道：中線 = MA(n)，上下軌 = 中線 ± mult × 母體標準差。"""
    mid = sma(closes, n)
    up: list[Num] = []
    lo: list[Num] = []
    for i, m in enumerate(mid):
        if m is None:
            up.append(None)
            lo.append(None)
            continue
        win = closes[i - n + 1 : i + 1]
        sd = (sum((v - m) ** 2 for v in win) / n) ** 0.5
        up.append(m + mult * sd)
        lo.append(m - mult * sd)
    return up, mid, lo


def true_range(highs, lows, closes) -> list[float]:
    out = []
    for i in range(len(closes)):
        if i == 0:
            out.append(highs[0] - lows[0])
        else:
            pc = closes[i - 1]
            out.append(max(highs[i] - lows[i], abs(highs[i] - pc), abs(lows[i] - pc)))
    return out


def _wilder(values: Sequence[float], n: int, start: int = 0) -> list[Num]:
    """Wilder 平滑：從 start 起前 n 個取平均，之後 (前值×(n−1)+今值)/n。"""
    out: list[Num] = [None] * len(values)
    if len(values) < start + n:
        return out
    avg = sum(values[start : start + n]) / n
    out[start + n - 1] = avg
    for i in range(start + n, len(values)):
        avg = (avg * (n - 1) + values[i]) / n
        out[i] = avg
    return out


def atr(highs, lows, closes, n: int = 14) -> list[Num]:
    return _wilder(true_range(highs, lows, closes), n)


def dmi(highs, lows, closes, n: int = 14):
    """DMI：+DI、−DI、ADX (Wilder)。"""
    size = len(closes)
    pdm, mdm = [0.0] * size, [0.0] * size
    for i in range(1, size):
        up, dn = highs[i] - highs[i - 1], lows[i - 1] - lows[i]
        if up > dn and up > 0:
            pdm[i] = up
        if dn > up and dn > 0:
            mdm[i] = dn
    tr = _wilder(true_range(highs, lows, closes), n, 1)
    ps, ms = _wilder(pdm, n, 1), _wilder(mdm, n, 1)
    pdi: list[Num] = [None] * size
    mdi: list[Num] = [None] * size
    dx = [0.0] * size
    for i in range(size):
        if tr[i] is None:
            continue
        pdi[i] = 100 * ps[i] / tr[i] if tr[i] else 0.0
        mdi[i] = 100 * ms[i] / tr[i] if tr[i] else 0.0
        s = pdi[i] + mdi[i]
        dx[i] = 100 * abs(pdi[i] - mdi[i]) / s if s else 0.0
    return pdi, mdi, _wilder(dx, n, n)


def cci(highs, lows, closes, n: int = 20) -> list[Num]:
    tp = [(h + lo + c) / 3 for h, lo, c in zip(highs, lows, closes)]
    ma = sma(tp, n)
    out: list[Num] = []
    for i, m in enumerate(ma):
        if m is None:
            out.append(None)
            continue
        md = sum(abs(v - m) for v in tp[i - n + 1 : i + 1]) / n
        out.append((tp[i] - m) / (0.015 * md) if md else 0.0)
    return out


def williams(highs, lows, closes, n: int = 14) -> list[Num]:
    """威廉指標 %R：0 最強、−100 最弱。"""
    out: list[Num] = []
    for i in range(len(closes)):
        if i < n - 1:
            out.append(None)
            continue
        hh, ll = max(highs[i - n + 1 : i + 1]), min(lows[i - n + 1 : i + 1])
        out.append(-50.0 if hh == ll else (hh - closes[i]) / (hh - ll) * -100)
    return out


def mfi(highs, lows, closes, vols, n: int = 14) -> list[Num]:
    """資金流量指標：用典型價 × 成交量算的 RSI。"""
    tp = [(h + lo + c) / 3 for h, lo, c in zip(highs, lows, closes)]
    out: list[Num] = [None] * len(closes)
    for i in range(n, len(closes)):
        pos = neg = 0.0
        for j in range(i - n + 1, i + 1):
            flow = tp[j] * vols[j]
            if tp[j] > tp[j - 1]:
                pos += flow
            elif tp[j] < tp[j - 1]:
                neg += flow
        out[i] = 50.0 if pos + neg == 0 else 100 * pos / (pos + neg)
    return out


def obv(closes, vols) -> list[float]:
    out, acc = [], 0.0
    for i in range(len(closes)):
        if i and closes[i] > closes[i - 1]:
            acc += vols[i]
        elif i and closes[i] < closes[i - 1]:
            acc -= vols[i]
        out.append(acc)
    return out


PATTERNS = ("bull_engulf", "bear_engulf", "hammer", "shooting", "doji", "morning", "evening", "three_red", "three_black")


def patterns_at(o, h, lo, c, i: int) -> list[str]:
    """第 i 根 K 線完成的型態。門檻是常見定義的簡化版，不保證跟其他軟體一樣。"""
    found = []
    rng = h[i] - lo[i]
    if rng <= 0:
        return found
    body = abs(c[i] - o[i])
    top, bot = max(o[i], c[i]), min(o[i], c[i])
    upper, lower = h[i] - top, bot - lo[i]
    if body <= rng * 0.1:
        found.append("doji")
    # 錘子要出現在 5 天跌勢後、流星要在 5 天漲勢後
    if i >= 5 and body > rng * 0.1:
        if lower >= 2 * body and upper <= body * 0.5 and c[i - 1] < c[i - 5]:
            found.append("hammer")
        if upper >= 2 * body and lower <= body * 0.5 and c[i - 1] > c[i - 5]:
            found.append("shooting")
    if i >= 1:
        pb = c[i - 1] - o[i - 1]
        if pb < 0 < c[i] - o[i] and o[i] <= c[i - 1] and c[i] >= o[i - 1] and body > abs(pb):
            found.append("bull_engulf")
        if pb > 0 > c[i] - o[i] and o[i] >= c[i - 1] and c[i] <= o[i - 1] and body > abs(pb):
            found.append("bear_engulf")
    if i >= 2:
        r1, b1 = h[i - 2] - lo[i - 2], c[i - 2] - o[i - 2]
        r2, b2 = h[i - 1] - lo[i - 1], abs(c[i - 1] - o[i - 1])
        mid1 = (c[i - 2] + o[i - 2]) / 2
        small = r1 > 0 and abs(b1) >= r1 * 0.5 and b2 <= abs(b1) * 0.4
        if small and b1 < 0 and max(o[i - 1], c[i - 1]) <= mid1 and c[i] > o[i] and c[i] > mid1:
            found.append("morning")
        if small and b1 > 0 and min(o[i - 1], c[i - 1]) >= mid1 and c[i] < o[i] and c[i] < mid1:
            found.append("evening")
        rs = [h[j] - lo[j] for j in (i - 2, i - 1, i)]
        if all(r > 0 for r in rs):
            up3 = all(c[j] - o[j] >= rs[j - i + 2] * 0.5 for j in (i - 2, i - 1, i))
            dn3 = all(o[j] - c[j] >= rs[j - i + 2] * 0.5 for j in (i - 2, i - 1, i))
            if up3 and c[i - 2] < c[i - 1] < c[i]:
                found.append("three_red")
            if dn3 and c[i - 2] > c[i - 1] > c[i]:
                found.append("three_black")
    return found

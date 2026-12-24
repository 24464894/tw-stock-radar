"""技術指標 (technical indicators)，全部用收盤後的日資料計算。

公式採台灣看盤軟體常見的定義；site/js/indicators.js 是同一套公式的 JavaScript 版，
tests/test_indicators_js.py 會比對兩邊結果一致。
"""

from __future__ import annotations

from typing import Sequence

Num = float | None


def last_break(bars: Sequence[Sequence]) -> int:
    """最後一次「價格基準改變」的位置 (股票分割、減資、大額除權)，沒有就回 0。

    前後價格不能直接比，均線、KD、MACD 要從那一天重新算。判斷方式：官方參考價
    (收盤 − 漲跌) 跟前一根收盤差超過 20～25%；沒有官方漲跌時用收盤價比。一般漲跌停是 10%。
    """
    for i in range(len(bars) - 1, 0, -1):
        b, prev = bars[i], bars[i - 1][4]
        change = b[6] if len(b) > 6 else None
        ratio = (b[4] - (change or 0)) / prev
        if ratio < 0.8 or ratio > 1.25:
            return i
    return 0


def sma(values: Sequence[float], n: int) -> list[Num]:
    out: list[Num] = []
    s = 0.0
    for i, v in enumerate(values):
        s += v
        if i >= n:
            s -= values[i - n]
        out.append(s / n if i >= n - 1 else None)
    return out


def ema(values: Sequence[float], n: int) -> list[Num]:
    """以第一筆數值當起始值的 EMA，alpha = 2/(n+1)。"""
    out: list[Num] = []
    k = 2 / (n + 1)
    prev = None
    for v in values:
        prev = v if prev is None else prev + k * (v - prev)
        out.append(prev)
    return out


def kd(highs: Sequence[float], lows: Sequence[float], closes: Sequence[float], n: int = 9):
    """台灣常用 KD：RSV(9)，K = 2/3 K' + 1/3 RSV，D = 2/3 D' + 1/3 K，起始值 50。"""
    ks: list[Num] = []
    ds: list[Num] = []
    k = d = 50.0
    for i in range(len(closes)):
        if i < n - 1:
            ks.append(None)
            ds.append(None)
            continue
        hh = max(highs[i - n + 1 : i + 1])
        ll = min(lows[i - n + 1 : i + 1])
        rsv = 50.0 if hh == ll else (closes[i] - ll) / (hh - ll) * 100
        k = k * 2 / 3 + rsv / 3
        d = d * 2 / 3 + k / 3
        ks.append(k)
        ds.append(d)
    return ks, ds


def macd(closes: Sequence[float], fast: int = 12, slow: int = 26, signal: int = 9):
    """回傳 DIF、DEA (訊號線)、柱狀體 OSC = DIF - DEA。"""
    ef = ema(closes, fast)
    es = ema(closes, slow)
    dif = [a - b for a, b in zip(ef, es)]
    dea = ema(dif, signal)
    hist = [a - b for a, b in zip(dif, dea)]
    return dif, dea, hist


def rsi(closes: Sequence[float], n: int = 14) -> list[Num]:
    """Wilder RSI：前 n 天用平均，之後用 Wilder 平滑。"""
    out: list[Num] = [None] * len(closes)
    if len(closes) <= n:
        return out
    gains = losses = 0.0
    for i in range(1, n + 1):
        ch = closes[i] - closes[i - 1]
        gains += max(ch, 0)
        losses += max(-ch, 0)
    ag, al = gains / n, losses / n
    out[n] = 100.0 if al == 0 else 100 - 100 / (1 + ag / al)
    for i in range(n + 1, len(closes)):
        ch = closes[i] - closes[i - 1]
        ag = (ag * (n - 1) + max(ch, 0)) / n
        al = (al * (n - 1) + max(-ch, 0)) / n
        out[i] = 100.0 if al == 0 else 100 - 100 / (1 + ag / al)
    return out


def crossed_up(a: Sequence[Num], b: Sequence[Num]) -> bool:
    """最後一天 a 由下往上穿越 b (黃金交叉)。"""
    if len(a) < 2 or None in (a[-1], a[-2], b[-1], b[-2]):
        return False
    return a[-2] <= b[-2] and a[-1] > b[-1]


def crossed_down(a: Sequence[Num], b: Sequence[Num]) -> bool:
    if len(a) < 2 or None in (a[-1], a[-2], b[-1], b[-2]):
        return False
    return a[-2] >= b[-2] and a[-1] < b[-1]

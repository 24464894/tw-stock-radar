"""資料來源 (data sources).

只用政府資料開放平臺 (data.gov.tw) 上、採「政府資料開放授權條款-第1版」的資料集。
每個來源都標明 data.gov.tw 資料集編號，方便在網站上標示出處 (attribution)。
"""

from __future__ import annotations

import http.client
import time
import urllib.error
import urllib.request

USER_AGENT = "tw-stock-radar/0.1 (+https://github.com/24464894/tw-stock-radar)"

SOURCES = {
    "twse_quotes": {
        "name": "臺灣證券交易所｜盤後資訊 > 個股日成交資訊",
        "dataset": "https://data.gov.tw/dataset/11549",
        "url": "https://www.twse.com.tw/exchangeReport/STOCK_DAY_ALL?response=open_data",
    },
    "twse_margin": {
        "name": "臺灣證券交易所｜融資融券與可借券賣出額度 > 融資融券餘額",
        "dataset": "https://data.gov.tw/dataset/11680",
        "url": "https://www.twse.com.tw/exchangeReport/MI_MARGN?response=open_data&selectType=ALL",
    },
    "tpex_quotes": {
        "name": "證券櫃檯買賣中心｜上櫃股票行情",
        "dataset": "https://data.gov.tw/dataset/11370",
        "url": "https://www.tpex.org.tw/web/stock/aftertrading/DAILY_CLOSE_quotes/stk_quote_result.php?l=zh-tw&o=data",
    },
    "tpex_margin": {
        "name": "證券櫃檯買賣中心｜上櫃股票融資融券餘額",
        "dataset": "https://data.gov.tw/dataset/11387",
        "url": "https://www.tpex.org.tw/web/stock/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&o=data",
    },
    "tpex_insti": {
        "name": "證券櫃檯買賣中心｜上櫃股票三大法人買賣明細資訊",
        "dataset": "https://data.gov.tw/dataset/11856",
        "url": "https://www.tpex.org.tw/web/stock/3insti/DAILY_TradE/3itrade_hedge_result.php?l=zh-tw&se=EW&t=D&o=data",
    },
}

LICENSE = {
    "name": "政府資料開放授權條款-第1版",
    "url": "https://data.gov.tw/license",
}


def download(url: str, retries: int = 3, timeout: int = 60) -> str:
    """下載 CSV 並轉成文字。自動處理 UTF-8 (含 BOM) 與 Big5/CP950。"""
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
            return decode(raw)
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, ConnectionError) as err:
            last_err = err
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"下載失敗 {url}: {last_err}")


def decode(raw: bytes) -> str:
    for enc in ("utf-8-sig", "cp950", "big5"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")

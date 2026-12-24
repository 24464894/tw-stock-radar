"""下載中斷時要重試，不能只抓一半就放棄。"""
import http.client
import unittest
from unittest import mock

from fetcher import sources


class _Resp:
    def __init__(self, result):
        self.result = result

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


class DownloadRetry(unittest.TestCase):
    def test_retries_when_transfer_is_cut_off(self):
        replies = [_Resp(http.client.IncompleteRead(b"half")), _Resp("代號,名稱".encode("utf-8"))]
        with mock.patch.object(sources.urllib.request, "urlopen", side_effect=replies), \
                mock.patch.object(sources.time, "sleep"):
            self.assertEqual(sources.download("https://example.invalid/x.csv"), "代號,名稱")

    def test_gives_up_with_clear_error(self):
        replies = [_Resp(http.client.IncompleteRead(b"half")) for _ in range(3)]
        with mock.patch.object(sources.urllib.request, "urlopen", side_effect=replies), \
                mock.patch.object(sources.time, "sleep"):
            with self.assertRaises(RuntimeError):
                sources.download("https://example.invalid/x.csv")


if __name__ == "__main__":
    unittest.main()

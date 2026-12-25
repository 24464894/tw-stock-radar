"""把 JavaScript 切成一段一段，只為了找出字串和樣板字串。不執行、不改語法。

    scan(src) → [Str | Tpl | Regex | Name]，依出現順序；樣板裡 ${…} 的內容會再往下切，放在 Tpl.holes
"""
import re
from dataclasses import dataclass, field

CJK = re.compile(r"[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]")
IDENT = re.compile(r"[A-Za-z_$\u00a1-\uffff][\w$\u00a1-\uffff]*")
NUMBER = re.compile(r"\d[\w.]*|\.\d[\w]*")
# 這些字後面接的 / 是正規表示式，不是除號
BEFORE_REGEX = {"return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "await", "yield", "instanceof"}


class LexError(ValueError):
    pass


@dataclass
class Str:
    start: int
    end: int
    raw: str            # 含引號
    prev: str = ""      # 前一個符號，用來分辨 'a': 這種物件的鍵

    @property
    def value(self):
        return unescape(self.raw[1:-1])


@dataclass
class Regex:
    start: int
    end: int
    raw: str


@dataclass
class Name:
    start: int
    end: int
    raw: str


@dataclass
class Tpl:
    start: int
    end: int
    texts: list = field(default_factory=list)   # 每段固定文字（原始寫法），比 holes 多一段
    holes: list = field(default_factory=list)   # [(start, end, [裡面的項目])]


ESC = re.compile(r"\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r?\n|.)", re.S)
SIMPLE = {"n": "\n", "r": "\r", "t": "\t", "b": "\b", "f": "\f", "v": "\v", "0": "\0"}


def unescape(raw):
    def one(m):
        c = m.group(1)
        if c[0] == "u":
            return chr(int(c[2:-1] if c[1] == "{" else c[1:], 16))
        if c[0] == "x" and len(c) == 3:
            return chr(int(c[1:], 16))
        if c in ("\n", "\r\n"):
            return ""
        return SIMPLE.get(c, c)
    return ESC.sub(one, raw)


def scan(src, pos=0, until_brace=False):
    """until_brace：從 ${ 後面開始，切到對應的 } 為止，回傳 (項目, } 的位置)"""
    out, i, n, depth = [], pos, len(src), 0
    prev, prev_kind = "", ""             # 前一個有意義的符號
    parens = []                          # 每個 ( 前面是不是 if / while / for
    after_ctrl = False
    while i < n:
        c = src[i]
        if c.isspace():
            i += 1
            continue
        if src.startswith("//", i):
            j = src.find("\n", i)
            i = n if j < 0 else j
            continue
        if src.startswith("/*", i):
            i = src.index("*/", i) + 2
            continue
        if c in "'\"":
            j = i + 1
            while src[j] != c:
                if src[j] == "\n":
                    raise LexError(f"字串沒有結束：第 {src.count(chr(10), 0, i) + 1} 行")
                j += 2 if src[j] == "\\" else 1
            out.append(Str(i, j + 1, src[i:j + 1], prev))
            i, prev, prev_kind = j + 1, "'", "value"
        elif c == "`":
            t = Tpl(i, 0)
            j = k = i + 1
            while src[j] != "`":
                if src[j] == "\\":
                    j += 2
                elif src.startswith("${", j):
                    t.texts.append(src[k:j])
                    inner, close = scan(src, j + 2, True)
                    t.holes.append((j + 2, close, inner))
                    j = k = close + 1
                else:
                    j += 1
            t.texts.append(src[k:j])
            t.end = j + 1
            out.append(t)
            i, prev, prev_kind = j + 1, "`", "value"
        elif c == "/" and (prev_kind in ("", "op") or after_ctrl or prev in BEFORE_REGEX):
            j, cls = i + 1, False
            while src[j] != "/" or cls:
                if src[j] == "\n":
                    raise LexError(f"看不懂的 /：第 {src.count(chr(10), 0, i) + 1} 行")
                if src[j] == "\\":
                    j += 1
                elif src[j] == "[":
                    cls = True
                elif src[j] == "]":
                    cls = False
                j += 1
            j += 1
            while j < n and src[j].isalpha():
                j += 1
            out.append(Regex(i, j, src[i:j]))
            i, prev, prev_kind = j, "/re/", "value"
        elif (m := NUMBER.match(src, i)) and prev != ".":
            i, prev, prev_kind = m.end(), "0", "value"
        elif m := IDENT.match(src, i):
            if CJK.search(m.group()):
                out.append(Name(i, m.end(), m.group()))
            i, prev, prev_kind = m.end(), m.group(), "value"
        else:
            after = False
            if c == "(":
                parens.append(prev in ("if", "while", "for", "with"))
            elif c == ")":
                after = parens.pop() if parens else False
            elif c == "{":
                depth += 1
            elif c == "}":
                if until_brace and depth == 0:
                    return out, i
                depth -= 1
            two = src[i:i + 2]
            if two in ("++", "--"):      # a++ / b：++ 當作值的結尾
                i, prev, prev_kind = i + 2, two, prev_kind
                continue
            if two == "=>":
                i, prev, prev_kind = i + 2, two, "op"
                continue
            i, prev = i + 1, c
            prev_kind = "value" if c in ")]}" else "op"
            after_ctrl = after
            continue
        after_ctrl = False
    if until_brace:
        raise LexError("樣板字串沒有結束")
    return out

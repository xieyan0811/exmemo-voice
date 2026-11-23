"""朗读前的文本清理，供 edge.py 与 kokoro.py 共用。"""

import re


def clean_line(line):
    """去掉 Markdown 标记、链接和无法朗读的符号，只保留文字与常见标点。

    没有任何文字或数字的行（如分隔线、纯符号）返回空字符串。
    """
    line = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", line)
    line = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", line)
    line = re.sub(r"^\s*#{1,6}\s*", "", line)
    line = re.sub(r"^\s*(?:[-+*>]|\d+\.)\s+", "", line)
    line = re.sub(r"[*`_~|<>{}\[\]\\]", " ", line)
    line = re.sub(r"[^\u4e00-\u9fffA-Za-z0-9\s，。！？；：、,.!?;:'\"“”‘’（）()%+\-/]", " ", line)
    line = " ".join(line.split())
    return line if re.search(r"[\u4e00-\u9fffA-Za-z0-9]", line) else ""

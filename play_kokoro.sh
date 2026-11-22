#!/usr/bin/env bash
# 用法：./play_kokoro.sh <txt文件> [--no-play]
# 把文件复制到 /tmp 后调用 kokora.py，使生成的 wav 位于 /tmp 下。

set -euo pipefail

if [[ $# -lt 1 ]]; then
    echo "用法：$0 <txt文件> [--no-play]" >&2
    exit 1
fi

PYTHON="/home/xieyan/.venvs/mypythonenv/bin/python"
KOKORO_PY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/kokoro.py"

SRC="$(realpath "$1")"
shift

if [[ ! -f "$SRC" ]]; then
    echo "文件不存在：$SRC" >&2
    exit 1
fi

TMP_TXT="/tmp/$(basename "$SRC")"
if [[ "$SRC" != "$TMP_TXT" ]]; then
    cp "$SRC" "$TMP_TXT"
fi

# 其余参数（如 --no-play）原样传给 kokora.py
"$PYTHON" "$KOKORO_PY" "$TMP_TXT" "$@" 2>/dev/null

echo "wav 已生成：/tmp/$(basename "${TMP_TXT%.*}").kokoro.wav"

#!/usr/bin/env bash
# 用法：./play_tts.sh <txt文件> [--engine kokoro|edge] [--no-play]
# 默认引擎为 edge，也可以用环境变量 TTS_ENGINE 修改默认值。
# 其余参数（如 --no-play）原样传给对应的 Python 脚本。
# 文件会复制到 /tmp 后再合成，使生成的 wav 位于 /tmp 下。

set -euo pipefail

# 解析软链接，保证从 ~/.local/bin 等位置调用时也能找到项目目录。
TOOLS_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
PYTHON="${EXMEMO_VOICE_PYTHON:-/home/xieyan/.venvs/mypythonenv/bin/python}"

usage() {
    echo "用法：$0 <txt文件> [--engine kokoro|edge] [--no-play]" >&2
    exit 1
}

if [[ $# -lt 1 ]]; then
    usage
fi

ENGINE="${TTS_ENGINE:-edge}"
SRC=""
EXTRA_ARGS=()

while [[ $# -gt 0 ]]; do
    case "$1" in
        --engine)
            [[ $# -ge 2 ]] || usage
            ENGINE="$2"
            shift 2
            ;;
        --engine=*)
            ENGINE="${1#--engine=}"
            shift
            ;;
        -h|--help)
            usage
            ;;
        *)
            if [[ -z "$SRC" ]]; then
                SRC="$1"
            else
                EXTRA_ARGS+=("$1")
            fi
            shift
            ;;
    esac
done

[[ -n "$SRC" ]] || usage

case "$ENGINE" in
    kokoro)
        PY_SCRIPT="$TOOLS_DIR/kokoro.py"
        SUFFIX="kokoro"
        ;;
    edge)
        PY_SCRIPT="$TOOLS_DIR/edge.py"
        SUFFIX="edge"
        ;;
    *)
        echo "未知引擎：$ENGINE（可选 kokoro 或 edge）" >&2
        exit 1
        ;;
esac

SRC="$(realpath "$SRC")"
if [[ ! -f "$SRC" ]]; then
    echo "文件不存在：$SRC" >&2
    exit 1
fi

TMP_TXT="/tmp/$(basename "$SRC")"
if [[ "$SRC" != "$TMP_TXT" ]]; then
    cp "$SRC" "$TMP_TXT"
fi

echo "引擎：$ENGINE"
"$PYTHON" "$PY_SCRIPT" "$TMP_TXT" ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"}

echo "wav 已生成：/tmp/$(basename "${TMP_TXT%.*}").${SUFFIX}.wav"

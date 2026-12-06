#!/usr/bin/env bash
# exmemo-voice 朗读入口（Linux / macOS）。实际逻辑在 src/play_tts.py 中，本脚本只负责选择 Python 解释器。
#
# 用法：
#   ./play_tts.sh 文章.txt [--engine kokoro|edge] [--no-play]
#
# 解释器由环境变量 EXMEMO_VOICE_PYTHON 指定；未设置时使用作者本机的 venv，换机器请设置该变量。

set -euo pipefail

# 解析软链接，保证从 ~/.local/bin 等位置调用时也能找到项目目录。
HERE="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
DEFAULT_VENV="$HOME/.venvs/exmemo-voice/bin/python"
PYTHON="${EXMEMO_VOICE_PYTHON:-$DEFAULT_VENV}"
if [ ! -x "$PYTHON" ]; then
  PYTHON="$(command -v python3)"
fi

exec "$PYTHON" "$HERE/src/play_tts.py" "$@"

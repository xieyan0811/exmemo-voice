#!/usr/bin/env bash
# 把 exmemo-voice 安装为命令行工具（软链接到 play_tts.sh）。
# 用法：
#   ./install.sh                 安装到 ~/.local/bin/exmemo-voice
#   ./install.sh <目录>           安装到指定目录
#   ./install.sh --uninstall     卸载（只删除指向本项目的链接）

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
TARGET="$SCRIPT_DIR/play_tts.sh"
CMD_NAME="exmemo-voice"

ACTION="install"
BIN_DIR="${EXMEMO_VOICE_BIN_DIR:-$HOME/.local/bin}"

while [[ $# -gt 0 ]]; do
    case "$1" in
        --uninstall)
            ACTION="uninstall"
            shift
            ;;
        -h|--help)
            sed -n '2,7p' "$0"
            exit 0
            ;;
        *)
            BIN_DIR="$1"
            shift
            ;;
    esac
done

LINK="$BIN_DIR/$CMD_NAME"

if [[ "$ACTION" == "uninstall" ]]; then
    if [[ -L "$LINK" && "$(readlink -f "$LINK")" == "$(readlink -f "$TARGET")" ]]; then
        rm "$LINK"
        echo "已卸载：$LINK"
    else
        echo "未找到指向本项目的链接：$LINK" >&2
        exit 1
    fi
    exit 0
fi

chmod +x "$TARGET"
mkdir -p "$BIN_DIR"

if [[ -e "$LINK" && ! -L "$LINK" ]]; then
    echo "错误：$LINK 已存在且不是软链接，未覆盖。" >&2
    exit 1
fi

ln -sfn "$TARGET" "$LINK"
echo "已安装：$LINK -> $TARGET"

case ":$PATH:" in
    *":$BIN_DIR:"*)
        ;;
    *)
        echo "注意：$BIN_DIR 不在 PATH 中，请把下面这行加入 ~/.bashrc 或 ~/.zshrc："
        echo "  export PATH=\"$BIN_DIR:\$PATH\""
        ;;
esac

echo "试一下：$CMD_NAME 某个文件.txt --engine edge --no-play"

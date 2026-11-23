#!/usr/bin/env python3
"""朗读 txt 文件的统一入口（Linux / macOS / Windows 通用）。

用法：
    python play_tts.py <txt文件> [--engine kokoro|edge] [--no-play]

默认引擎来自 config.json 的 tts_engine 或环境变量 TTS_ENGINE，未设置时为 edge。
输入文件会复制到系统临时目录后再合成，生成的 wav 也在临时目录下。
用当前解释器启动 edge.py 或 kokoro.py，所以依赖装在哪个 Python 里，就用哪个 Python 运行本脚本。
"""

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import config

HERE = Path(__file__).resolve().parent

# 引擎名 -> (合成脚本, 输出 wav 的后缀标记)
ENGINES = {
    "edge": ("edge.py", "edge"),
    "kokoro": ("kokoro.py", "kokoro"),
}


def main():
    parser = argparse.ArgumentParser(description="用 edge 或 kokoro 朗读 txt 文件")
    parser.add_argument("txt", type=Path, help="要朗读的 txt 文件")
    parser.add_argument("--engine", choices=list(ENGINES), default=config.TTS_ENGINE,
                        help=f"朗读引擎，默认 {config.TTS_ENGINE}")
    parser.add_argument("--no-play", action="store_true", help="只合成并保存 wav，不播放")
    args, extra = parser.parse_known_args()

    if not args.txt.is_file():
        sys.exit(f"文件不存在：{args.txt}")

    src = args.txt.resolve()
    tmp_txt = Path(tempfile.gettempdir()) / src.name
    if src != tmp_txt.resolve():
        shutil.copyfile(src, tmp_txt)

    script, tag = ENGINES[args.engine]
    print(f"引擎：{args.engine}")

    cmd = [sys.executable, str(HERE / script), str(tmp_txt)]
    if args.no_play:
        cmd.append("--no-play")
    cmd.extend(extra)

    result = subprocess.run(cmd)
    if result.returncode != 0:
        sys.exit(result.returncode)

    wav = tmp_txt.parent / f"{tmp_txt.stem}.{tag}.wav"
    print(f"wav 已生成：{wav}")


if __name__ == "__main__":
    main()

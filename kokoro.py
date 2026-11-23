import argparse
import asyncio
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import phonemizer
import soundfile as sf
from kokoro_onnx import Kokoro
from misaki import zh

# 模型路径优先读取环境变量（VS Code 扩展会通过它传入设置中的路径）。
MODEL_PATH = os.environ.get("EXMEMO_VOICE_KOKORO_MODEL", "/exports/download/onnx/kokoro-v1.1-zh.fp16.onnx")
VOICES_PATH = os.environ.get("EXMEMO_VOICE_KOKORO_VOICES", "/exports/download/onnx/voices-v1.1-zh.bin")
VOICE = "zf_001"
SPEED = 1.0
UNKNOWN_PHONEME = "❓"  # misaki 遇到无法识别的字符时输出的占位符


# 去掉 Markdown 标记、链接和无法朗读的符号，只保留文字与常见标点。
def clean_line(line):
    line = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", line)
    line = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", line)
    line = re.sub(r"^\s*#{1,6}\s*", "", line)
    line = re.sub(r"^\s*(?:[-+*>]|\d+\.)\s+", "", line)
    line = re.sub(r"[*`_~|<>{}\[\]\\]", " ", line)
    line = re.sub(r"[^\u4e00-\u9fffA-Za-z0-9\s，。！？；：、,.!?;:'\"“”‘’（）()%+\-/]", " ", line)
    line = " ".join(line.split())
    # 没有任何文字或数字的行（如分隔线、纯符号）直接丢弃
    return line if re.search(r"[\u4e00-\u9fffA-Za-z0-9]", line) else ""


# 中文用 Kokoro 中文版配套的 Misaki G2P；夹杂的英文用 eSpeak 转音素。
def english_g2p(text):
    return phonemizer.phonemize(
        text,
        language="en-us",
        preserve_punctuation=True,
        with_stress=True,
    ).strip()


def make_player(sample_rate):
    """优先用 paplay，其次 ffplay，从标准输入读取 float32 原始音频流。"""
    if shutil.which("paplay"):
        cmd = ["paplay", "--raw", "--format=float32le",
               f"--rate={sample_rate}", "--channels=1"]
    elif shutil.which("ffplay"):
        cmd = ["ffplay", "-nodisp", "-autoexit", "-loglevel", "error",
               "-f", "f32le", "-ar", str(sample_rate), "-ac", "1", "-i", "pipe:0"]
    else:
        return None
    return subprocess.Popen(cmd, stdin=subprocess.PIPE)

# 逐行读取 txt：每行先做 G2P，再流式合成并边合成边播放，同时保存完整 wav。
async def read_text_file(txt_path, kokoro, g2p, play):
    lines = [clean_line(line)
             for line in txt_path.read_text(encoding="utf-8").splitlines()]
    lines = [line for line in lines if line]
    if not lines:
        raise ValueError(f"文件没有可朗读的内容：{txt_path}")

    chunks = []
    sample_rate = None
    player = None
    player_enabled = play
    started_at = time.perf_counter()
    first_chunk_at = None

    try:
        for line_no, line in enumerate(lines, 1):
            phonemes, _ = g2p(line)
            phonemes = " ".join(phonemes.replace(UNKNOWN_PHONEME, " ").split())
            if not phonemes:
                print(f"跳过第 {line_no} 行：没有可朗读的音素")
                continue
            try:
                async for samples, chunk_sample_rate in kokoro.create_stream(
                    phonemes,
                    voice=VOICE,
                    speed=SPEED,
                    is_phonemes=True,
                ):
                    if first_chunk_at is None:
                        first_chunk_at = time.perf_counter()
                        sample_rate = chunk_sample_rate
                    elif chunk_sample_rate != sample_rate:
                        raise ValueError("流式音频块的采样率不一致")
                    chunks.append(samples)

                    if player_enabled:
                        if player is None:
                            player = make_player(chunk_sample_rate)
                            if player is None:
                                player_enabled = False
                                print("未找到 paplay 或 ffplay，只保存 wav，不播放。")
                        if player is not None:
                            player.stdin.write(samples.astype(np.float32).tobytes())
                            player.stdin.flush()
            except ValueError as error:
                print(f"跳过第 {line_no} 行：{error}")
                continue
            print(f"已读第 {line_no}/{len(lines)} 行")
    finally:
        if player is not None:
            player.stdin.close()
            player.wait()

    finished_at = time.perf_counter()
    if not chunks:
        raise RuntimeError("Kokoro 流式合成没有返回音频块")

    audio = np.concatenate(chunks)
    output_path = txt_path.with_suffix(".kokoro.wav")
    sf.write(output_path, audio, sample_rate)
    audio_duration = len(audio) / sample_rate
    total_time = finished_at - started_at
    first_chunk_wait = first_chunk_at - started_at

    print(f"文本行数：{len(lines)}")
    print(f"文本字符数：{sum(len(line) for line in lines)}")
    print(f"音频块数：{len(chunks)}")
    print(f"首块等待：{first_chunk_wait:.2f} 秒")
    print(f"合成总耗时：{total_time:.2f} 秒")
    print(f"音频总时长：{audio_duration:.2f} 秒")
    print(f"实时倍速：{audio_duration / total_time:.2f} 倍")
    print(f"音频已保存：{output_path}")


def main():
    parser = argparse.ArgumentParser(description="用 Kokoro 流式朗读 txt 文件")
    parser.add_argument("txt", type=Path, help="要朗读的 txt 文件")
    parser.add_argument("--no-play", action="store_true", help="只合成并保存 wav，不播放")
    args = parser.parse_args()

    if not args.txt.is_file():
        sys.exit(f"文件不存在：{args.txt}")

    if not Path(MODEL_PATH).is_file():
        sys.exit(f"找不到 Kokoro 模型文件：{MODEL_PATH}（可设置环境变量 EXMEMO_VOICE_KOKORO_MODEL）")
    if not Path(VOICES_PATH).is_file():
        sys.exit(f"找不到 Kokoro 音色文件：{VOICES_PATH}（可设置环境变量 EXMEMO_VOICE_KOKORO_VOICES）")

    kokoro = Kokoro(MODEL_PATH, VOICES_PATH)
    g2p = zh.ZHG2P(version="1.1", en_callable=english_g2p)
    asyncio.run(read_text_file(args.txt, kokoro, g2p, play=not args.no_play))


if __name__ == "__main__":
    main()
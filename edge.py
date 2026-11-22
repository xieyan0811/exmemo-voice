import argparse
import asyncio
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import edge_tts
import numpy as np
import soundfile as sf

VOICE = "zh-CN-XiaoxiaoNeural"  # 中文女声，可换成 zh-CN-YunxiNeural 等
RATE = "+0%"                    # 语速，例如 "+20%" 或 "-10%"
VOLUME = "+0%"
SAMPLE_RATE = 24000             # edge-tts 输出为 24kHz 单声道 mp3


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


async def synthesize(text):
    """调用 edge-tts，返回整句的 mp3 字节。"""
    communicate = edge_tts.Communicate(text, VOICE, rate=RATE, volume=VOLUME)
    buffer = bytearray()
    async for message in communicate.stream():
        if message["type"] == "audio":
            buffer.extend(message["data"])
    if not buffer:
        raise RuntimeError("edge-tts 没有返回音频")
    return bytes(buffer)


def decode_mp3(mp3_bytes):
    """用 ffmpeg 把 mp3 解码成单声道 float32 PCM。"""
    result = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", "pipe:0",
         "-f", "f32le", "-ac", "1", "-ar", str(SAMPLE_RATE), "pipe:1"],
        input=mp3_bytes,
        capture_output=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg 解码失败：{result.stderr.decode(errors='ignore').strip()}")
    return np.frombuffer(result.stdout, dtype=np.float32)


def make_player():
    """优先用 paplay，其次 ffplay，从标准输入读取 float32 原始音频流。"""
    if shutil.which("paplay"):
        cmd = ["paplay", "--raw", "--format=float32le",
               f"--rate={SAMPLE_RATE}", "--channels=1"]
    elif shutil.which("ffplay"):
        cmd = ["ffplay", "-nodisp", "-autoexit", "-loglevel", "error",
               "-f", "f32le", "-ar", str(SAMPLE_RATE), "-ac", "1", "-i", "pipe:0"]
    else:
        return None
    return subprocess.Popen(cmd, stdin=subprocess.PIPE)


async def fetch_samples(line_no, line):
    """合成并解码一行，失败时打印原因并返回 None。"""
    try:
        mp3_bytes = await synthesize(line)
        return await asyncio.to_thread(decode_mp3, mp3_bytes)
    except Exception as error:
        print(f"跳过第 {line_no} 行：{error}")
        return None


# 逐行读取 txt：下一行在后台预先合成，当前行播放的同时进行，同时保存完整 wav。
async def read_text_file(txt_path, play):
    lines = [clean_line(line)
             for line in txt_path.read_text(encoding="utf-8").splitlines()]
    lines = [line for line in lines if line]
    if not lines:
        raise ValueError(f"文件没有可朗读的内容：{txt_path}")

    chunks = []
    player = None
    player_enabled = play
    started_at = time.perf_counter()
    first_chunk_at = None

    pending = asyncio.ensure_future(fetch_samples(1, lines[0]))
    try:
        for index, line in enumerate(lines):
            line_no = index + 1
            samples = await pending
            if index + 1 < len(lines):
                pending = asyncio.ensure_future(fetch_samples(line_no + 1, lines[index + 1]))
            if samples is None:
                continue

            if first_chunk_at is None:
                first_chunk_at = time.perf_counter()
            chunks.append(samples)

            if player_enabled:
                if player is None:
                    player = make_player()
                    if player is None:
                        player_enabled = False
                        print("未找到 paplay 或 ffplay，只保存 wav，不播放。")
                if player is not None:
                    try:
                        await asyncio.to_thread(write_to_player, player, samples)
                    except BrokenPipeError:
                        player_enabled = False
                        print("播放器已退出，后续只保存 wav。")

            print(f"已读第 {line_no}/{len(lines)} 行")
    finally:
        if player is not None:
            player.stdin.close()
            player.wait()

    finished_at = time.perf_counter()
    if not chunks:
        raise RuntimeError("edge-tts 没有合成出任何音频")

    audio = np.concatenate(chunks)
    output_path = txt_path.with_suffix(".edge.wav")
    sf.write(output_path, audio, SAMPLE_RATE)
    audio_duration = len(audio) / SAMPLE_RATE
    total_time = finished_at - started_at
    first_chunk_wait = first_chunk_at - started_at

    print(f"文本行数：{len(lines)}")
    print(f"文本字符数：{sum(len(line) for line in lines)}")
    print(f"音频段数：{len(chunks)}")
    print(f"首段等待：{first_chunk_wait:.2f} 秒")
    print(f"合成总耗时：{total_time:.2f} 秒")
    print(f"音频总时长：{audio_duration:.2f} 秒")
    print(f"实时倍速：{audio_duration / total_time:.2f} 倍")
    print(f"音频已保存：{output_path}")


def write_to_player(player, samples):
    player.stdin.write(samples.astype(np.float32).tobytes())
    player.stdin.flush()


def main():
    parser = argparse.ArgumentParser(description="用 edge-tts 朗读 txt 文件")
    parser.add_argument("txt", type=Path, help="要朗读的 txt 文件")
    parser.add_argument("--no-play", action="store_true", help="只合成并保存 wav，不播放")
    args = parser.parse_args()

    if not args.txt.is_file():
        sys.exit(f"文件不存在：{args.txt}")
    if not shutil.which("ffmpeg"):
        sys.exit("未找到 ffmpeg，无法解码 edge-tts 的 mp3 音频。")

    asyncio.run(read_text_file(args.txt, play=not args.no_play))


if __name__ == "__main__":
    main()

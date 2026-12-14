#!/usr/bin/env python3
"""麦克风实时语音识别（X-ASR 160ms 流式 zipformer transducer，自带标点）。

音频持续喂进流式模型，边解码边刷新文本；检测到断句就把当前文本定稿换行。
模型训练时自带标点 token，不需要额外的标点模型，也不需要 VAD 切句。

用法：
    python3 asr.py                    # 麦克风实时
    python3 asr.py --wav a.wav --live # 用音频文件模拟流式，看增量输出
"""

import argparse
import os
import queue
import re
import sys

import numpy as np
import sherpa_onnx
import sounddevice as sd

import config

SAMPLE_RATE = 16000
BLOCK = 512  # 16kHz 下约 32ms，越小出字越顺，太小会白跑空解码

# 中文（含中文标点）之间的空格来自 BPE 的 ▁，显示时要去掉；中英之间保留一个
CJK = r"[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]"
CJK_SPACE_RE = re.compile(rf"(?<={CJK})\s+(?={CJK})")


def tidy(text):
    """去掉 BPE 带来的中文间空格，并压缩连续空白。"""
    text = text.replace("\u2581", " ")
    text = CJK_SPACE_RE.sub("", text)
    return re.sub(r"\s+", " ", text).strip()


END_PUNCT = "，。？！、；：,.?!;:"


def ensure_end_punct(text):
    """断句定稿时补齐句末标点。

    endpoint 是靠静音判定断句的，模型在静音处被切断时通常不会预测句末标点，
    所以这里补一个句号，免得一句话没标点就被换行。
    """
    if not text:
        return text
    return text if text[-1] in END_PUNCT else text + "。"


class DeltaPrinter:
    """把流式文本增量打到屏幕上，只追加、不重绘整行。

    Why 不用 \\r 原地刷新：中文句子很容易超过终端宽度，终端会自动软换行，
    这时 \\r 只能回到最后一个物理行的行首，上一帧残留的那几行清不掉，屏幕上
    就积出一串重复的残影。而流式结果实测是单调追加的，增量打印既不会花屏，
    重定向到文件时也不会留一堆回车符。
    """

    def __init__(self):
        self.printed = ""

    def emit(self, text):
        if text.startswith(self.printed):
            sys.stdout.write(text[len(self.printed):])
            self.printed = text
        elif len(text) > len(self.printed):
            # 少见：模型改写了已打印的部分。打出去的收不回来，换行重打完整文本，
            # 宁可多一次重复，也不要让增量拼出错位的话。
            sys.stdout.write("\n" + text)
            self.printed = text
        # text 比已打印的还短时（模型短暂回退）什么都不做，等它重新长过 printed
        sys.stdout.flush()

    def newline(self):
        sys.stdout.write("\n")
        sys.stdout.flush()
        self.printed = ""


def build_recognizer(model_dir, threads, silence=None):
    """silence（秒）映射成 endpoint 的静音判定阈值；不给就用库默认规则。"""
    endpoint_kwargs = {}
    if silence:
        endpoint_kwargs = {
            "rule1_min_trailing_silence": max(silence * 2, 1.2),
            "rule2_min_trailing_silence": silence,
        }
    return sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=os.path.join(model_dir, "tokens.txt"),
        encoder=os.path.join(model_dir, "encoder.int8.onnx"),
        decoder=os.path.join(model_dir, "decoder.onnx"),
        joiner=os.path.join(model_dir, "joiner.int8.onnx"),
        num_threads=threads,
        sample_rate=SAMPLE_RATE,
        feature_dim=80,
        decoding_method="greedy_search",
        enable_endpoint_detection=True,  # 不显式打开的话 is_endpoint 永远是 False，句子永远不换行
        **endpoint_kwargs,
    )


def missing_files(model_dir):
    required = ["tokens.txt", "encoder.int8.onnx", "decoder.onnx", "joiner.int8.onnx"]
    paths = [os.path.join(model_dir, name) for name in required]
    return [p for p in paths if not os.path.isfile(p)]


def resolve_model_dir(model_dir):
    """扩展/插件若还传着旧的模型目录，认出来后回退到配置里的流式模型目录。"""
    if not missing_files(model_dir):
        return model_dir
    fallback = config.ASR_STREAM_MODEL_DIR
    if not missing_files(fallback):
        print(f"提示：{model_dir} 不是流式模型目录，改用 {fallback}", file=sys.stderr)
        return fallback
    return model_dir


def feed(recognizer, stream, samples):
    """喂一段音频，并把当前能解的都解出来。"""
    stream.accept_waveform(SAMPLE_RATE, samples)
    while recognizer.is_ready(stream):
        recognizer.decode_stream(stream)


def drain(recognizer, stream):
    """喂完之后把尾巴解干净。"""
    stream.input_finished()
    while recognizer.is_ready(stream):
        recognizer.decode_stream(stream)


def run_wav(recognizer, path, chunk_seconds=0.1, live=False):
    import soundfile as sf

    samples, sr = sf.read(path, dtype="float32")
    if samples.ndim > 1:
        samples = samples[:, 0]
    if sr != SAMPLE_RATE:
        raise SystemExit(f"需要 16kHz 音频，当前 {sr}Hz")

    stream = recognizer.create_stream()
    step = int(SAMPLE_RATE * chunk_seconds)
    last = ""
    printer = DeltaPrinter()
    for i in range(0, len(samples), step):
        feed(recognizer, stream, samples[i:i + step])
        text = tidy(recognizer.get_result(stream))
        if live:
            printer.emit(text)  # 模拟麦克风下的显示方式
        elif text != last:
            print(f"[{i / SAMPLE_RATE:5.2f}s] {text}", flush=True)
            last = text
    drain(recognizer, stream)
    final = tidy(recognizer.get_result(stream))
    if live:
        printer.emit(final)
        printer.newline()
    print(f"[最终]  {final}")
    return final


def run_mic(recognizer, device):
    audio_q = queue.Queue()

    def callback(indata, frames, time_info, status):
        if status:
            print(status, file=sys.stderr)
        audio_q.put(indata[:, 0].copy())

    stream = recognizer.create_stream()
    printer = DeltaPrinter()

    print("开始收音，Ctrl+C 退出", file=sys.stderr)
    with sd.InputStream(
        samplerate=SAMPLE_RATE,
        channels=1,
        dtype="float32",
        device=device,
        blocksize=BLOCK,
        callback=callback,
    ):
        try:
            while True:
                feed(recognizer, stream, audio_q.get())
                text = tidy(recognizer.get_result(stream))
                if recognizer.is_endpoint(stream):
                    if text:
                        printer.emit(ensure_end_punct(text))
                        printer.newline()
                    recognizer.reset(stream)
                elif text != printer.printed:
                    printer.emit(text)
        except KeyboardInterrupt:
            drain(recognizer, stream)
            final = tidy(recognizer.get_result(stream))
            if final:
                printer.emit(final)
            printer.newline()
            print("已退出", file=sys.stderr)


def main():
    parser = argparse.ArgumentParser(description="麦克风流式语音识别（X-ASR，自带标点）")
    parser.add_argument("--model-dir", default=config.ASR_STREAM_MODEL_DIR,
                        help=f"流式模型目录，默认 {config.ASR_STREAM_MODEL_DIR}")
    parser.add_argument("--threads", type=int, default=config.ASR_THREADS,
                        help=f"推理线程数，默认 {config.ASR_THREADS}")
    parser.add_argument("--device", default=None, help="麦克风设备名或编号，默认系统默认输入")
    parser.add_argument("--wav", default=None, help="用音频文件模拟流式，不打开麦克风")
    parser.add_argument("--chunk", type=float, default=0.1,
                        help="--wav 模式下每次喂入的秒数，默认 0.1")
    parser.add_argument("--live", action="store_true",
                        help="配合 --wav，用麦克风模式那种增量打印方式输出，便于验证显示效果")
    parser.add_argument("--silence", type=float, default=None,
                        help="断句判定的静音时长（秒），映射到 endpoint 规则")
    args = parser.parse_args()

    model_dir = resolve_model_dir(args.model_dir)
    missing = missing_files(model_dir)
    if missing:
        print("缺少模型文件：\n  " + "\n  ".join(missing), file=sys.stderr)
        print("请检查 --model-dir（或 config.json 中的 asr_stream_model_dir）。", file=sys.stderr)
        sys.exit(2)

    recognizer = build_recognizer(model_dir, args.threads, args.silence)

    if args.wav:
        run_wav(recognizer, args.wav, args.chunk, args.live)
        return

    device = args.device
    if device is not None and device.isdigit():
        device = int(device)  # 纯数字视为设备编号，否则按设备名处理
    run_mic(recognizer, device)


if __name__ == "__main__":
    main()

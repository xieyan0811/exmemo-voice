#!/usr/bin/env python3
"""麦克风实时语音识别（最简版）：麦克风 -> Silero VAD 切句 -> Paraformer 输出最终文本。"""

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
WINDOW = 512  # Silero VAD 要求的分块大小（16kHz 下约 32ms）
TAG_RE = re.compile(r"<\|[^|]*\|>")  # 去掉 SenseVoice 输出的 <|zh|><|NEUTRAL|> 等标记


def build_vad(vad_model, min_silence):
    cfg = sherpa_onnx.VadModelConfig()
    cfg.silero_vad.model = vad_model
    cfg.silero_vad.threshold = 0.5
    cfg.silero_vad.min_silence_duration = min_silence
    cfg.silero_vad.min_speech_duration = 0.25
    cfg.silero_vad.max_speech_duration = 20
    cfg.silero_vad.window_size = WINDOW
    cfg.sample_rate = SAMPLE_RATE
    return sherpa_onnx.VoiceActivityDetector(cfg, buffer_size_in_seconds=100)


def build_recognizer(model_dir, threads):
    return sherpa_onnx.OfflineRecognizer.from_paraformer(
        paraformer=f"{model_dir}/model.int8.onnx",
        tokens=f"{model_dir}/tokens.txt",
        num_threads=threads,
    )


def transcribe(recognizer, samples):
    stream = recognizer.create_stream()
    stream.accept_waveform(SAMPLE_RATE, samples)
    recognizer.decode_stream(stream)
    return TAG_RE.sub("", stream.result.text).strip()


def missing_files(model_dir, vad_model):
    """返回缺失的模型文件列表。"""
    required = [
        os.path.join(model_dir, "model.int8.onnx"),
        os.path.join(model_dir, "tokens.txt"),
        vad_model,
    ]
    return [p for p in required if not os.path.isfile(p)]


def main():
    parser = argparse.ArgumentParser(description="麦克风实时语音识别（最简版）")
    parser.add_argument("--model-dir", default=config.ASR_MODEL_DIR,
                        help=f"Paraformer 模型目录（含 model.int8.onnx 与 tokens.txt），默认 {config.ASR_MODEL_DIR}")
    parser.add_argument("--vad-model", default=config.ASR_VAD_MODEL,
                        help=f"silero_vad.onnx 路径，默认 {config.ASR_VAD_MODEL}")
    parser.add_argument("--threads", type=int, default=config.ASR_THREADS,
                        help=f"推理线程数，默认 {config.ASR_THREADS}")
    parser.add_argument("--silence", type=float, default=config.ASR_SILENCE,
                        help=f"判停静音时长（秒），默认 {config.ASR_SILENCE}")
    parser.add_argument("--device", default=None, help="麦克风设备名或编号，默认系统默认输入")
    args = parser.parse_args()

    missing = missing_files(args.model_dir, args.vad_model)
    if missing:
        print("缺少模型文件：\n  " + "\n  ".join(missing), file=sys.stderr)
        print("请检查 --model-dir 和 --vad-model（或 config.json 中的 asr_model_dir、asr_vad_model），或运行 scripts/check_env.py 查看详情。", file=sys.stderr)
        sys.exit(2)

    device = args.device
    if device is not None and device.isdigit():
        device = int(device)  # 纯数字视为设备编号，否则按设备名处理

    vad = build_vad(args.vad_model, args.silence)
    recognizer = build_recognizer(args.model_dir, args.threads)
    audio_q = queue.Queue()

    def callback(indata, frames, time_info, status):
        if status:
            print(status, file=sys.stderr)
        audio_q.put(indata[:, 0].copy())

    pending = np.zeros(0, dtype=np.float32)
    print("开始收音，Ctrl+C 退出", file=sys.stderr)
    with sd.InputStream(
        samplerate=SAMPLE_RATE,
        channels=1,
        dtype="float32",
        device=device,
        blocksize=WINDOW,
        callback=callback,
    ):
        try:
            while True:
                pending = np.concatenate([pending, audio_q.get()])
                while len(pending) >= WINDOW:
                    vad.accept_waveform(pending[:WINDOW])
                    pending = pending[WINDOW:]
                while not vad.empty():
                    segment = np.asarray(vad.front.samples, dtype=np.float32)
                    vad.pop()
                    text = transcribe(recognizer, segment)
                    if text:
                        print(text, flush=True)
        except KeyboardInterrupt:
            print("\n已退出", file=sys.stderr)


if __name__ == "__main__":
    main()

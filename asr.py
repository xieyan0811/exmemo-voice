#!/usr/bin/env python3
"""麦克风实时语音识别（最简版）：麦克风 -> Silero VAD 切句 -> Paraformer 输出最终文本。"""

import argparse
import queue
import re
import sys

import numpy as np
import sherpa_onnx
import sounddevice as sd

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


def main():
    parser = argparse.ArgumentParser(description="麦克风实时语音识别（最简版）")
    parser.add_argument("--model-dir", required=True, help="Paraformer 模型目录（含 model.int8.onnx 与 tokens.txt）")
    parser.add_argument("--vad-model", required=True, help="silero_vad.onnx 路径")
    parser.add_argument("--threads", type=int, default=4, help="推理线程数，默认 4")
    parser.add_argument("--silence", type=float, default=0.6, help="判停静音时长（秒），默认 0.6")
    parser.add_argument("--device", default=None, help="麦克风设备名或编号，默认系统默认输入")
    args = parser.parse_args()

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
        device=args.device,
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

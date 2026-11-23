"""exmemo-voice 的统一配置。所有脚本从这里读取模型路径、音色和默认参数。

优先级：环境变量 > 项目目录下的 config.json > 本文件中的默认值。
config.json 可选，复制 config.example.json 为 config.json 后修改即可（config.json 不纳入 git）。
"""

import json
import os
from pathlib import Path

CONFIG_FILE = Path(__file__).resolve().parents[1] / "config.json"

DEFAULTS = {
    "tts_engine": "edge",                                          # edge 或 kokoro
    "edge_voice": "zh-CN-XiaoxiaoNeural",                          # 也可以换成 zh-CN-YunxiNeural 等
    "edge_rate": "+0%",                                            # 例如 "+20%" 或 "-10%"
    "edge_volume": "+0%",
    "kokoro_model": "/exports/download/onnx/kokoro-v1.1-zh.fp16.onnx",
    "kokoro_voices": "/exports/download/onnx/voices-v1.1-zh.bin",
    "kokoro_voice": "zf_001",
    "kokoro_speed": 1.0,
    "asr_model_dir": "/exports/download/asr/sherpa-onnx-paraformer-zh-small-2024-03-09",
    "asr_vad_model": "/exports/download/asr/silero_vad.onnx",
    "asr_threads": 4,
    "asr_silence": 0.6,                                            # 判停静音时长（秒）
}

# 同名环境变量优先于 config.json；没有对应环境变量的键不设置。
ENV_OVERRIDES = {
    "tts_engine": "TTS_ENGINE",
    "kokoro_model": "EXMEMO_VOICE_KOKORO_MODEL",
    "kokoro_voices": "EXMEMO_VOICE_KOKORO_VOICES",
}


def _load_file():
    if not CONFIG_FILE.is_file():
        return {}
    try:
        data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise SystemExit(f"config.json 格式错误（{CONFIG_FILE}）：{error}")
    unknown = sorted(set(data) - set(DEFAULTS))
    if unknown:
        raise SystemExit(f"config.json 含有未知配置项：{', '.join(unknown)}")
    return data


def _resolve(key):
    env_name = ENV_OVERRIDES.get(key)
    if env_name and os.environ.get(env_name):
        return os.environ[env_name]
    return _file_values.get(key, DEFAULTS[key])


_file_values = _load_file()

TTS_ENGINE = _resolve("tts_engine")
EDGE_VOICE = _resolve("edge_voice")
EDGE_RATE = _resolve("edge_rate")
EDGE_VOLUME = _resolve("edge_volume")
KOKORO_MODEL = _resolve("kokoro_model")
KOKORO_VOICES = _resolve("kokoro_voices")
KOKORO_VOICE = _resolve("kokoro_voice")
KOKORO_SPEED = _resolve("kokoro_speed")
ASR_MODEL_DIR = _resolve("asr_model_dir")
ASR_VAD_MODEL = _resolve("asr_vad_model")
ASR_THREADS = _resolve("asr_threads")
ASR_SILENCE = _resolve("asr_silence")

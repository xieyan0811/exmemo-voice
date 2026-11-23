#!/usr/bin/env python3
"""检查 exmemo-voice 的运行环境：Python 包、系统命令、模型文件和麦克风。

只做检查，不安装、不修改任何文件。

用法：
    python scripts/check_env.py [--only asr|edge|kokoro|all]
                                [--asr-model-dir DIR] [--vad-model FILE]
                                [--kokoro-model FILE] [--kokoro-voices FILE]

退出码：所选检查项全部通过返回 0，否则返回 1。
"""

import argparse
import importlib.util
import os
import platform
import shutil
import sys
from pathlib import Path

# 让 config.py（项目根目录）可以被导入
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import config  # noqa: E402

GROUPS = ["asr", "edge", "kokoro"]

# 默认模型路径来自项目根目录的 config.py（可被 config.json 或环境变量覆盖）

TITLES = {
    "asr": "语音识别（ASR）",
    "edge": "朗读：edge 引擎",
    "kokoro": "朗读：kokoro 引擎",
}

# 每组需要的 Python 包：(import 名, pip 包名)
PY_DEPS = {
    "asr": [("sherpa_onnx", "sherpa-onnx"), ("sounddevice", "sounddevice"), ("numpy", "numpy")],
    "edge": [("edge_tts", "edge-tts"), ("soundfile", "soundfile"), ("numpy", "numpy")],
    "kokoro": [
        ("kokoro_onnx", "kokoro-onnx"),
        ("misaki", "misaki"),
        ("phonemizer", "phonemizer"),
        ("soundfile", "soundfile"),
        ("numpy", "numpy"),
    ],
}

# 每组需要的系统命令：(显示名, 候选命令名)，任一存在即可
SYS_CMDS = {
    "edge": [("ffmpeg", ["ffmpeg"])],
    "kokoro": [("espeak", ["espeak-ng", "espeak"])],
}


def ok(msg):
    print(f"  [OK]   {msg}")


def missing(msg):
    print(f"  [缺少] {msg}")


def hint(msg):
    print(f"  [提示] {msg}")


def check_python_modules(group):
    passed = True
    for mod, pip_name in PY_DEPS[group]:
        if importlib.util.find_spec(mod) is None:
            missing(f"Python 包 {mod} 未安装，可执行：pip install {pip_name}")
            passed = False
        else:
            ok(f"Python 包 {mod}")
    return passed


def check_system_commands(group):
    passed = True
    for label, candidates in SYS_CMDS.get(group, []):
        found = next((c for c in candidates if shutil.which(c)), None)
        if found:
            ok(f"{label}：{shutil.which(found)}")
        else:
            missing(f"{label} 未找到（在 PATH 中查找：{' / '.join(candidates)}）")
            passed = False
    return passed


def check_player():
    for cmd in ["paplay", "ffplay"]:
        if shutil.which(cmd):
            ok(f"播放器：{cmd}")
            return
    hint("没有找到 paplay 或 ffplay，朗读只会保存 wav 文件，不会自动播放。")


def check_audio():
    """枚举麦克风输入设备。sounddevice 在 Linux 缺少 libportaudio2 时会在导入或枚举时报 OSError。"""
    try:
        import sounddevice as sd

        inputs = [
            (i, d["name"])
            for i, d in enumerate(sd.query_devices())
            if d["max_input_channels"] > 0
        ]
    except OSError as e:
        missing(f"sounddevice 无法加载 PortAudio：{e}")
        hint("Linux 请执行：sudo apt install libportaudio2。Windows 一般随 pip 安装即可，失败时重装 sounddevice。")
        return False
    except Exception as e:
        missing(f"无法读取音频设备：{e}")
        return False

    if not inputs:
        missing("没有可用的麦克风输入设备。")
        return False

    ok(f"麦克风输入设备 {len(inputs)} 个（编号：名称，编号可用于 --device）")
    for i, name in inputs:
        print(f"           {i}: {name}")
    return True


def check_file(label, path):
    if not path:
        missing(f"{label} 未指定")
        return False
    if os.path.isfile(path):
        ok(f"{label}：{path}")
        return True
    missing(f"{label} 不存在：{path}")
    return False


def check_asr_models(model_dir, vad_model):
    if not model_dir:
        missing("未指定 --asr-model-dir（Paraformer 模型目录）")
        return False
    passed = check_file("Paraformer model.int8.onnx", os.path.join(model_dir, "model.int8.onnx"))
    passed = check_file("Paraformer tokens.txt", os.path.join(model_dir, "tokens.txt")) and passed
    passed = check_file("Silero VAD 模型", vad_model) and passed
    return passed


def check_kokoro_models(model, voices):
    passed = check_file("Kokoro 模型（.onnx）", model)
    passed = check_file("Kokoro 音色（.bin）", voices) and passed
    return passed


def check_group(group, args):
    print(f"\n[{TITLES[group]}]")
    results = [check_python_modules(group), check_system_commands(group)]

    if group == "asr":
        # 只有 sounddevice 能导入时才检查设备，否则依赖检查已经报错
        if importlib.util.find_spec("sounddevice") is not None:
            results.append(check_audio())
        results.append(check_asr_models(args.asr_model_dir, args.vad_model))
    elif group == "edge":
        check_player()
    elif group == "kokoro":
        check_player()
        results.append(check_kokoro_models(args.kokoro_model, args.kokoro_voices))

    return all(results)


def main():
    parser = argparse.ArgumentParser(description="检查 exmemo-voice 运行环境（只检查，不修改任何文件）")
    parser.add_argument("--only", choices=["all"] + GROUPS, default="all", help="只检查某一部分，默认全部")
    parser.add_argument(
        "--asr-model-dir",
        default=config.ASR_MODEL_DIR,
        help="Paraformer 模型目录（含 model.int8.onnx 与 tokens.txt）",
    )
    parser.add_argument("--vad-model", default=config.ASR_VAD_MODEL, help="silero_vad.onnx 路径")
    parser.add_argument(
        "--kokoro-model",
        default=config.KOKORO_MODEL,
        help="Kokoro 模型 .onnx 路径（默认读取 config.json 与环境变量 EXMEMO_VOICE_KOKORO_MODEL）",
    )
    parser.add_argument(
        "--kokoro-voices",
        default=config.KOKORO_VOICES,
        help="Kokoro 音色 .bin 路径（默认读取 config.json 与环境变量 EXMEMO_VOICE_KOKORO_VOICES）",
    )
    args = parser.parse_args()

    print(f"系统：{platform.system()} {platform.release()}")
    print(f"Python：{sys.version.split()[0]}  解释器：{sys.executable}")

    selected = GROUPS if args.only == "all" else [args.only]
    results = {group: check_group(group, args) for group in selected}

    print("\n结果：")
    for group in selected:
        print(f"  {TITLES[group]}：{'通过' if results[group] else '未通过'}")

    failed = [g for g in selected if not results[g]]
    if failed:
        print("有未通过的项，请按 [缺少] 行处理，安装步骤见 .agents/skills/exmemo-voice-setup/SKILL.md。")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()

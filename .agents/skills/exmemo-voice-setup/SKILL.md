---
name: exmemo-voice-setup
description: 引导用户安装和配置 exmemo-voice 的本地语音能力（kokoro/edge 朗读、Paraformer 语音识别 ASR、VS Code 扩展）。用户说“怎么装”“安装 exmemo-voice”“配置语音”“装本地模型”“语音识别跑不起来”“缺依赖”“在 Windows 上用”“换模型路径”“VS Code 语音输入不工作”时使用。负责检查环境、给出安装命令、下载模型、写配置（需用户确认）、验证与排错；不负责修改朗读或识别的核心逻辑。
---

# exmemo-voice 安装与配置

本技能用于在一台新机器上把 exmemo-voice 跑起来。目标是：先检查，再补缺，最后验证。

## 原则

- 先运行检查脚本，根据输出决定做什么，不要一次性装所有东西。
- 安装 Python 包、apt 包、下载模型、修改配置，都要先告诉用户要执行什么，得到确认后再做。
- 不要替用户执行 git commit 或 git push。修改完成后告诉用户改了哪些文件，由用户自己提交。
- 不要把用户的绝对路径写死到代码里，路径只写进环境变量或 VS Code 设置。
- 不要把模型文件、音频、虚拟环境放进仓库。

## 第一步：运行检查脚本

在仓库根目录执行（用户指定的 Python 解释器优先）：

```bash
python scripts/check_env.py
```

脚本只检查，不修改任何文件。它会输出 [OK]、[缺少]、[提示] 三类标记，并在最后给出各部分是否通过。

可以只检查一部分：

```bash
python scripts/check_env.py --only asr
python scripts/check_env.py --only kokoro
python scripts/check_env.py --only edge
```

检查模型路径时传参数，例如：

```bash
python scripts/check_env.py --only asr --asr-model-dir /path/to/sherpa-onnx-paraformer-zh-small-2024-03-09 --vad-model /path/to/silero_vad.onnx
```

## 第二步：按缺口安装

根据 [缺少] 的条目逐项处理。

### Python 包

在用户的虚拟环境中安装，不要装到系统 Python：

```bash
pip install sherpa-onnx sounddevice numpy          # 语音识别
pip install edge-tts soundfile                     # edge 朗读
pip install kokoro-onnx misaki phonemizer soundfile  # kokoro 朗读
```

### 系统依赖（Linux，Debian / Ubuntu）

```bash
sudo apt install libportaudio2     # sounddevice 需要，缺少时会报 OSError
sudo apt install ffmpeg            # edge 引擎需要
sudo apt install espeak-ng         # kokoro 引擎需要
sudo apt install pulseaudio-utils  # 提供 paplay，用于播放
```

其他发行版请替换为对应的包管理命令。

## 第三步：下载模型

语音识别需要两个文件：

- Paraformer 模型目录，内含 model.int8.onnx 和 tokens.txt。
- Silero VAD 模型文件 silero_vad.onnx。

Kokoro 朗读需要：

- kokoro-v1.1-zh.fp16.onnx（或其他版本的 .onnx）
- voices-v1.1-zh.bin

下载地址和文件名以用户提供的为准。下载前先询问用户希望存放的目录，默认建议放在仓库之外，例如 ~/models/exmemo-voice/。

下载完成后再运行一次检查脚本，确认模型文件被识别。

## 第四步：写配置（需确认）

有两种配置方式，二选一或同时使用。写入前先把要写的内容给用户看，确认后再写。

### 环境变量（命令行和 VS Code 共用）

```bash
export EXMEMO_VOICE_PYTHON=/path/to/venv/bin/python
export EXMEMO_VOICE_KOKORO_MODEL=/path/to/kokoro-v1.1-zh.fp16.onnx
export EXMEMO_VOICE_KOKORO_VOICES=/path/to/voices-v1.1-zh.bin
export TTS_ENGINE=edge
```

### VS Code 设置

在设置中搜索 exmemoVoice，可以配置：

- exmemoVoice.pythonPath：运行 asr.py 的 Python 解释器。
- exmemoVoice.asrModelDir：Paraformer 模型目录。
- exmemoVoice.asrVadModelPath：silero_vad.onnx 路径。
- exmemoVoice.asrScriptPath：asr.py 路径，留空则使用朗读脚本所在目录下的 asr.py。
- exmemoVoice.asrDevice：麦克风编号，留空使用系统默认输入。
- exmemoVoice.kokoroModelPath、exmemoVoice.kokoroVoicesPath：Kokoro 模型路径。

## 第五步：验证

按顺序验证，每步通过再进行下一步。

1. 朗读（不播放，只生成文件）：

   ```bash
   ./play_tts.sh 测试.txt --engine edge --no-play
   ```

2. 语音识别（命令行）：

   ```bash
   python asr.py --model-dir <模型目录> --vad-model <silero_vad.onnx>
   ```

   对着麦克风说一句话，stdout 应该输出一行识别结果。Ctrl+C 停止。

3. VS Code 扩展：确认扩展已链接到 `~/.vscode/extensions/exmemo.voice-0.0.1`，然后执行 Developer: Reload Window。状态栏应出现麦克风按钮，点击后说话，识别结果会插入到光标处。

## 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 退出码 2，提示缺少模型文件 | 模型路径错误或文件没下载 | 检查 --model-dir 与 --vad-model，见第三步 |
| sounddevice 报 OSError，找不到 PortAudio | 缺少 libportaudio2 | sudo apt install libportaudio2 |
| 没有声音，或识别为空 | 默认麦克风不对 | 运行 python -m sounddevice 查看编号，设置 asrDevice |
| kokoro 报 espeak 相关错误 | 未安装 espeak-ng | sudo apt install espeak-ng |
| edge 无输出 | 无网络或缺少 ffmpeg | 检查网络与 ffmpeg |
| 播放没有声音，只生成 wav | 没有 paplay 或 ffplay | 安装 pulseaudio-utils，或使用 ffmpeg 自带的 ffplay |
| VS Code 提示找不到 Python | exmemoVoice.pythonPath 为空且没有 python3 | 设置 exmemoVoice.pythonPath 为虚拟环境的 python |
| 扩展没有反应 | 没有重新加载窗口，或软链接失效 | Reload Window；检查链接指向仓库的 vscode-extension |
| 语音输入插入到了其他文件 | 光标所在编辑器不是预期的 | 先点击目标编辑器再开始说话 |

## Windows 移植清单

已完成的部分（代码已就位，但尚未在 Windows 上实机运行）：

- 朗读入口：play_tts.py 是跨平台实现，play_tts.sh 只是 Linux / macOS 的薄包装。Windows 直接用 `python play_tts.py 文件.txt --engine edge`。
- 配置：config.py 统一读取配置，路径与音色写在 config.json（模板 config.example.json），不再散落在各脚本中。
- 安装：install.ps1 在 `$HOME\bin` 生成 exmemo-voice.cmd，不需要管理员权限，也不依赖软链接。
- 停止进程：扩展在 Windows 下用 taskkill /T /F 结束进程树，POSIX 下仍用进程组。
- 扩展启动朗读：Windows 下直接用 Python 运行 play_tts.py，不经过 bash。

仍需在 Windows 上确认的部分：

- 播放器：paplay 只在 Linux 常见。Windows 依赖 ffplay；如果没有，可改为用 Python 的 sounddevice 播放 wav。
- 解释器：扩展依次使用 exmemoVoice.pythonPath、环境变量 EXMEMO_VOICE_PYTHON、python。确认 Windows 上的 python 指向正确的虚拟环境。
- 进程停止：确认 taskkill 能结束 python 及其子进程（音频播放器），没有残留声音。
- 麦克风：sounddevice 在 Windows 一般无需额外安装，编号以 python -m sounddevice 的输出为准。
- 默认路径：config.example.json 中是 /exports/... 的 Linux 路径，Windows 用户需要在 config.json 或 VS Code 设置中改为自己的路径。
- 检查脚本 scripts/check_env.py 本身是跨平台的，可以直接在 Windows 上运行。

## 完成后

告诉用户：

- 已完成的步骤和仍未通过的检查项。
- 修改过的文件列表（如果有）。
- 提醒用户自行 review、提交和推送。

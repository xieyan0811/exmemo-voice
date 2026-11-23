# exmemo-voice

本地语音小工具，包含三部分：

- 朗读：把文本读出来，支持两个引擎。
  - kokoro：本地 Kokoro 中文模型（ONNX），离线运行。
  - edge：微软 Edge 在线语音（edge-tts），需要网络。
- 语音识别（ASR）：麦克风实时识别中文，基于 sherpa-onnx 的 Paraformer 与 Silero VAD，离线运行。
- VS Code 扩展：右键朗读、随时停止，并可以把语音识别结果插入到光标处。

首次安装或在新机器上配置，可以参考 [exmemo-voice-setup 技能](.agents/skills/exmemo-voice-setup/SKILL.md)，它会引导检查环境、安装依赖、下载模型和写配置。也可以直接运行检查脚本：

```bash
python scripts/check_env.py
```

## 目录结构

```text
exmemo-voice/
├── play_tts.sh                 Linux / macOS 入口，调用 play_tts.py
├── play_tts.py                 跨平台入口，通过 --engine 选择朗读引擎
├── config.py                   统一读取配置（环境变量 > config.json > 默认值）
├── config.example.json         配置模板，复制为 config.json 后修改
├── text_clean.py               朗读前的文本清理（两个引擎共用）
├── kokoro.py                   Kokoro 合成脚本
├── edge.py                     edge-tts 合成脚本，参数与 kokoro.py 一致
├── asr.py                      麦克风语音识别（Paraformer + Silero VAD）
├── install.sh                  安装 / 卸载命令行工具（Linux / macOS）
├── install.ps1                 安装 / 卸载命令行工具（Windows，尚未实机验证）
├── scripts/
│   └── check_env.py            检查运行环境（只检查，不修改）
├── .agents/
│   └── skills/
│       └── exmemo-voice-setup/ 安装与配置引导（给 agent 使用）
└── vscode-extension/           VS Code 扩展（朗读 / 停止 / 语音输入）
```

## 依赖

Python 依赖（在一个虚拟环境中安装）：

- kokoro 引擎：`kokoro_onnx`、`misaki`（中文 G2P）、`phonemizer`、`soundfile`、`numpy`
- edge 引擎：`edge-tts`、`soundfile`、`numpy`

系统依赖：

- espeak（供 phonemizer 使用，kokoro 引擎需要）
- ffmpeg（edge 引擎把 mp3 解码为音频流，需要）
- paplay（PulseAudio 播放，推荐）；没有时回退到 ffplay；都没有时只保存 wav

## 配置

所有模型路径、音色和默认参数集中在 [config.py](config.py) 中。优先级从高到低：

1. 环境变量：`TTS_ENGINE`、`EXMEMO_VOICE_KOKORO_MODEL`、`EXMEMO_VOICE_KOKORO_VOICES`。
2. 项目目录下的 `config.json`（可选，不纳入 git）。
3. [config.py](config.py) 中的默认值。

需要自定义时，复制模板后修改：

```bash
cp config.example.json config.json
```

配置项：

- 朗读：`tts_engine`、`edge_voice`、`edge_rate`、`edge_volume`、`kokoro_model`、`kokoro_voices`、`kokoro_voice`、`kokoro_speed`。
- 语音识别：`asr_model_dir`、`asr_vad_model`、`asr_threads`、`asr_silence`。

出现未知键或 JSON 格式错误时，脚本会直接报错退出。

Kokoro 模型文件需要自行下载。VS Code 扩展中的设置优先于 `config.json`，因为扩展会把非空的设置通过环境变量传给脚本。

`play_tts.sh` 默认使用作者本机的 venv，换机器时可以用环境变量指定解释器：

```bash
export EXMEMO_VOICE_PYTHON=/path/to/your/python
```

## 命令行用法

直接运行 `play_tts.sh`：

```bash
./play_tts.sh 文章.txt                        # 默认 edge 引擎，朗读
./play_tts.sh 文章.txt --engine edge          # 使用 edge 引擎
./play_tts.sh 文章.txt --no-play              # 只生成 wav，不播放
```

默认引擎是 edge，可以用环境变量修改：

```bash
export TTS_ENGINE=edge
```

输入文件会复制到 `/tmp` 后再合成，生成的 wav 也在 `/tmp` 下，文件名形如 `文章.edge.wav`。

Windows 没有 bash，直接用 Python 入口：

```bat
python play_tts.py 文章.txt --engine edge
```

wav 生成在系统临时目录中。Windows 上没有 paplay，播放依赖 ffplay；都没有时只保存 wav。

## 安装为命令 `exmemo-voice`

```bash
./install.sh                    # 安装到 ~/.local/bin/exmemo-voice
./install.sh /some/bin/dir      # 安装到指定目录
./install.sh --uninstall        # 卸载
```

安装方式是软链接，项目文件更新后不需要重新安装。如果 `~/.local/bin` 不在 PATH 中，脚本会给出需要加入 `~/.bashrc` 的那一行。

安装后：

```bash
exmemo-voice 文章.txt --engine edge
```

Windows 下运行 `install.ps1`，在 `$HOME\bin` 中生成 `exmemo-voice.cmd`：

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall
```

解释器取环境变量 `EXMEMO_VOICE_PYTHON`，未设置时使用 `python`。该脚本尚未在 Windows 上实机验证。

## VS Code 扩展

扩展位于 [vscode-extension](vscode-extension/)，扩展 id 为 `exmemo.voice`，功能：

- 编辑器右键：`exmemo-voice: 朗读（开始 / 停止）`，有选区读选区，否则读全文；再点一次停止。
- 资源管理器右键文件：`exmemo-voice: 朗读（开始 / 停止）`。
- 状态栏：左侧是朗读按钮（播放 / 停止图标），旁边是麦克风按钮（语音输入开始 / 停止）。
- 语音输入：状态栏的麦克风按钮，或命令 `exmemo-voice: 语音输入（开始 / 停止）`。开始后说话，每句识别结果插入到光标处；有选区时替换选区。切换到其他编辑器后，结果插入到最近一次活动的编辑器。

安装方法是把扩展目录链接到 VS Code 扩展目录，然后重新加载窗口：

```bash
ln -sfn /exports/mine/exmemo-voice/vscode-extension ~/.vscode/extensions/exmemo.voice-0.0.1
```

在 VS Code 设置中搜索 `exmemoVoice` 可以修改：

- `exmemoVoice.engine`：`edge` 或 `kokoro`，默认 `edge`。
- `exmemoVoice.kokoroModelPath`：Kokoro 模型文件（.onnx）路径。
- `exmemoVoice.kokoroVoicesPath`：Kokoro 音色文件（.bin）路径。
- `exmemoVoice.scriptPath`：朗读脚本路径。项目移动后需要修改。
- `exmemoVoice.pythonPath`：运行 asr.py 的 Python 解释器，留空时依次使用环境变量 EXMEMO_VOICE_PYTHON 与系统 python3。
- `exmemoVoice.asrScriptPath`：asr.py 路径，留空时使用朗读脚本同目录下的 asr.py。
- `exmemoVoice.asrModelDir`：Paraformer 模型目录。
- `exmemoVoice.asrVadModelPath`：silero_vad.onnx 路径。
- `exmemoVoice.asrDevice`：麦克风编号或名称，留空使用系统默认输入。

## 语音识别（ASR）

[asr.py](asr.py) 从默认麦克风收音，用 Silero VAD 切分句子，每识别出一句就在 stdout 输出一行，状态信息输出到 stderr。

```bash
python asr.py   # 使用 config.json 或默认的模型路径
python asr.py --model-dir /path/to/sherpa-onnx-paraformer-zh-small-2024-03-09 \
              --vad-model /path/to/silero_vad.onnx   # 临时指定模型
```

参数：

| 参数 | 说明 |
| --- | --- |
| --model-dir | Paraformer 模型目录，需含 model.int8.onnx 与 tokens.txt。省略时使用 `asr_model_dir` |
| --vad-model | silero_vad.onnx 路径。省略时使用 `asr_vad_model` |
| --threads | 推理线程数，省略时使用 `asr_threads` |
| --silence | 判停静音时长（秒），省略时使用 `asr_silence` |
| --device | 麦克风编号或名称，可选，默认系统输入。用 `python -m sounddevice` 查看 |

模型文件缺失时，脚本会列出缺少的文件并以退出码 2 结束。Ctrl+C 停止。

Linux 需要先安装 `libportaudio2`，否则 sounddevice 无法加载。

## 注意事项

- kokoro 引擎运行时 stderr 会输出较多 onnxruntime 警告，属正常现象。需要静默时可以使用 `2>/dev/null`。
- edge 引擎需要联网。

## 待办

- Windows 实机验证：play_tts.py、install.ps1 与扩展中的进程停止逻辑（taskkill）尚未在 Windows 上运行过。移植清单见 [exmemo-voice-setup 技能](.agents/skills/exmemo-voice-setup/SKILL.md)。

# exmemo-voice

把文本朗读出来的本地小工具，支持两个语音引擎：

- kokoro：本地 Kokoro 中文模型（ONNX），离线运行。
- edge：微软 Edge 在线语音（edge-tts），需要网络。

可以在命令行使用，也可以在 VS Code 里右键播放、随时停止。

## 目录结构

```text
exmemo-voice/
├── play_tts.sh        统一入口，通过 --engine 选择引擎
├── kokoro.py          Kokoro 合成脚本
├── edge.py            edge-tts 合成脚本，参数与 kokoro.py 一致
├── install.sh         安装 / 卸载命令行工具
└── kokoro-player/     VS Code 扩展（右键播放 / 停止）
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

Kokoro 模型文件需要自行下载。路径可以用环境变量 `EXMEMO_VOICE_KOKORO_MODEL`、`EXMEMO_VOICE_KOKORO_VOICES` 指定，也可以在 VS Code 设置中修改（设置优先）。未指定时使用 [kokoro.py](kokoro.py) 中的默认值：

```python
MODEL_PATH = "/exports/download/onnx/kokoro-v1.1-zh.fp16.onnx"
VOICES_PATH = "/exports/download/onnx/voices-v1.1-zh.bin"
VOICE = "zf_001"
SPEED = 1.0
```

Edge 引擎的音色和语速写在 [edge.py](edge.py) 中：

```python
VOICE = "zh-CN-XiaoxiaoNeural"   # 也可以换成 zh-CN-YunxiNeural 等
RATE = "+0%"                     # 例如 "+20%" 或 "-10%"
```

Python 解释器默认是 `/home/xieyan/.venvs/mypythonenv/bin/python`，可以用环境变量覆盖：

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

## VS Code 扩展

扩展位于 [kokoro-player](kokoro-player/)，功能：

- 编辑器右键：`exmemo-voice: 播放`（有选区读选区，否则读全文）、`exmemo-voice: 停止`。
- 资源管理器右键文件：`exmemo-voice: 播放`。

安装方法是把扩展目录链接到 VS Code 扩展目录，然后重新加载窗口：

```bash
ln -sfn /exports/mine/exmemo-voice/kokoro-player ~/.vscode/extensions/xieyan.kokoro-player-0.0.1
```

在 VS Code 设置中搜索 `kokoroPlayer` 可以修改：

- `kokoroPlayer.engine`：`edge` 或 `kokoro`，默认 `edge`。
- `kokoroPlayer.kokoroModelPath`：Kokoro 模型文件（.onnx）路径。
- `kokoroPlayer.kokoroVoicesPath`：Kokoro 音色文件（.bin）路径。
- `kokoroPlayer.scriptPath`：朗读脚本路径。项目移动后需要修改。

## 注意事项

- kokoro 引擎运行时 stderr 会输出较多 onnxruntime 警告，属正常现象。需要静默时可以使用 `2>/dev/null`。
- edge 引擎需要联网。

## 待办

- 把 `clean_line` 等重复代码抽成公共模块。
- 把模型路径、音色等配置集中到一个配置文件。
- 扩展名 `kokoro-player` 可以改为 `exmemo-voice`。

# exmemo-voice

本地离线语音小工具：朗读文本、中文语音识别，并附 VS Code 与 Obsidian 插件。

- 朗读：kokoro（本地）或 edge（在线）两个引擎。
- 语音识别：sherpa-onnx 的 X-ASR 160ms 流式模型，边说边出字、自带标点，离线运行。
- VS Code 扩展：朗读、停止，语音输入到光标处。

首次安装可以参考 [exmemo-voice-setup 技能](.agents/skills/exmemo-voice-setup/SKILL.md)，它会引导检查环境、安装依赖、下载模型和写配置。也可以直接运行 `python src/check_env.py` 检查环境。

## 目录结构

```text
exmemo-voice/
├── play_tts.sh / install.sh / install.ps1   入口与安装脚本
├── config.example.json                     配置模板
├── src/                                    Python 程序
│   ├── play_tts.py                         朗读入口（--engine 选择引擎）
│   ├── edge.py / kokoro.py                 两个合成引擎
│   ├── asr.py                              麦克风语音识别（流式，自带标点）
│   └── config.py / text_clean.py / check_env.py
├── vscode-extension/                       VS Code 扩展
├── obsidian-exmemo-voice/                  Obsidian 插件
└── .agents/skills/exmemo-voice-setup/      安装引导（给 agent 用）
```

## 依赖

- Python（同一个虚拟环境）：kokoro 需要 `kokoro_onnx`、`misaki`、`phonemizer`、`soundfile`、`numpy`；edge 需要 `edge-tts`、`soundfile`、`numpy`；ASR 需要 `sherpa-onnx`、`sounddevice`、`numpy`。
- 系统：espeak（kokoro）、ffmpeg（edge）、paplay 或 ffplay（播放，都没有时只保存 wav）、libportaudio2（Linux 麦克风）。

## 配置

优先级：环境变量 > 项目根目录的 `config.json`（可选，不纳入 git）> [src/config.py](src/config.py) 中的默认值。

```bash
cp config.example.json config.json   # 需要自定义时
```

可用的键见 [config.example.json](config.example.json)。未知键或 JSON 格式错误会直接报错。VS Code 设置会通过环境变量覆盖 `config.json`。

`play_tts.sh` 默认使用作者本机的 venv，换机器时设置：

```bash
export EXMEMO_VOICE_PYTHON=/path/to/your/python
```

## 命令行

```bash
./play_tts.sh 文章.txt                    # 默认 edge 引擎朗读
./play_tts.sh 文章.txt --engine kokoro    # 使用 kokoro
./play_tts.sh 文章.txt --no-play          # 只生成 wav，不播放
./install.sh                              # 安装为 ~/.local/bin/exmemo-voice（--uninstall 卸载）
```

wav 生成在系统临时目录，文件名形如 `文章.edge.wav`。

Windows 直接运行 `python src/play_tts.py 文章.txt --engine edge`，或运行 `install.ps1` 生成 `exmemo-voice.cmd`。Windows 部分尚未实测。

## VS Code 扩展

扩展 id 为 `exmemo.voice`，位于 [vscode-extension](vscode-extension/)。

```bash
ln -sfn /exports/mine/exmemo-voice/vscode-extension ~/.vscode/extensions/exmemo.voice-0.0.1
```

然后重新加载窗口。功能包括右键朗读（有选区读选区）、状态栏朗读与麦克风按钮。设置项在 VS Code 中搜索 `exmemoVoice` 即可查看，每项都有说明。

## 语音识别（ASR）

[src/asr.py](src/asr.py)：音频持续喂给 X-ASR 160ms 流式模型，边说边出字，模型自带标点，停顿自动断句换行。

```bash
python src/asr.py
python src/asr.py --model-dir <模型目录>
python src/asr.py --wav a.wav --live     # 用音频文件模拟流式输入
```

| 参数 | 说明 |
| --- | --- |
| --model-dir | 流式 ASR 模型目录（含 encoder.int8.onnx、decoder.onnx、joiner.int8.onnx、tokens.txt） |
| --threads | 推理线程数 |
| --silence | 断句判定的静音时长（秒），映射到 endpoint 规则 |
| --device | 麦克风编号或名称，用 `python -m sounddevice` 查看 |
| --wav / --live | 用音频文件模拟流式输入，验证增量输出 |

省略参数时使用配置中的 `asr_stream_model_dir`。模型缺失时以退出码 2 结束。Ctrl+C 停止。

## 注意事项

- kokoro 运行时 stderr 会有 onnxruntime 警告，属正常，可用 `2>/dev/null` 忽略。
- edge 需要联网。

## 待办

- Windows 实机验证（play_tts.py、install.ps1、扩展中的 taskkill）。移植清单见 [exmemo-voice-setup 技能](.agents/skills/exmemo-voice-setup/SKILL.md)。

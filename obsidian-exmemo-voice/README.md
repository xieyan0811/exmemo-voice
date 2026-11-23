# obsidian-exmemo-voice

在 Obsidian 中调用 exmemo-voice：朗读当前笔记或选区，并用本地 ASR 把语音输入到笔记里。依赖项目根目录的 `play_tts.sh` 与 `src/asr.py`，只支持桌面端。

## 功能

- 朗读当前笔记或选区：命令「朗读当前笔记或选区」。有选区读选区，没有则读全文（自动去掉 frontmatter）。TTS 引擎为 edge 或 kokoro，在设置中切换。
- 停止朗读：命令「停止朗读」，或再次点击状态栏的按钮。
- 语音输入：命令「开始/停止语音输入」。每识别出一句话，在开始时所在笔记的光标处插入一行。
- 状态栏按钮：底部状态栏显示朗读与录音两个图标按钮。朗读或录音时图标变为停止键。可在设置中关闭。

## 构建与安装

```bash
cd /exports/mine/exmemo-voice/obsidian-exmemo-voice
pnpm install
pnpm run build           # 生成 main.js
pnpm run build:install   # 构建并复制到 Nexus 库的 .obsidian/plugins/exmemo-voice/
```

安装后在 Obsidian 的「设置 → 第三方插件」中启用 exmemo-voice。

## 设置

| 设置 | 默认值 |
| --- | --- |
| 在状态栏显示按钮 | 开 |
| 项目目录 | /exports/mine/exmemo-voice |
| Python 解释器 | /home/xieyan/.venvs/mypythonenv/bin/python |
| TTS 引擎 | edge |
| Kokoro 模型 / 音色 | 留空则使用脚本默认值 |
| ASR 模型目录 | /exports/download/asr/sherpa-onnx-paraformer-zh-small-2024-03-09 |
| VAD 模型 | /exports/download/asr/silero_vad.onnx |
| ASR 线程数 / 判停时长 | 4 / 0.6 秒 |

## 说明

- 停止语音输入时，正在说的半句可能丢失，因为 VAD 只在一句说完后才输出。
- 子进程的输出与错误信息写入开发者控制台（Ctrl+Shift+I），标签为 `[exmemo-voice]`。
- 插件本身不做识别或合成，只负责启动与停止 exmemo-voice 的脚本，与 VS Code 扩展 `exmemo.voice` 的做法一致。

## 开源前待办

- 清理默认路径：[settings.ts](src/settings.ts) 中的 `DEFAULT_SETTINGS` 仍是 `/home/xieyan`、`/exports/...` 等个人路径，改为空值或占位，并同步更新上面的设置表。
- 写明测试范围：目前只在 Linux 下测试，ASR 为中文 Paraformer。Windows 与英文未测，README 需明确标注。
- Windows 支持暂不做：TTS 目前依赖 `bash play_tts.sh`，停止逻辑依赖进程组，两者在 Windows 上都不成立。
- 添加 LICENSE。
- 顶层 README 说明三个组件：命令行（`play_tts.sh`、`src/asr.py`）、VS Code 扩展（`exmemo.voice`）、Obsidian 插件（本目录）。
- 仓库描述：本地离线语音工具：朗读与中文语音输入，附 VS Code 与 Obsidian 插件。
- 补充模型下载与依赖安装说明。

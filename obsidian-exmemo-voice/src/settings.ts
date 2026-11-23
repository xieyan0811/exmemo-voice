import { PluginSettingTab, Setting, type App } from "obsidian";
import type ExMemoVoicePlugin from "./main";

export type TtsEngine = "edge" | "kokoro";

export interface ExMemoVoiceSettings {
  projectPath: string;
  pythonPath: string;
  ttsEngine: TtsEngine;
  kokoroModelPath: string;
  kokoroVoicesPath: string;
  asrModelDir: string;
  vadModelPath: string;
  asrThreads: number;
  asrSilence: number;
  showStatusButtons: boolean;
}

export const DEFAULT_SETTINGS: ExMemoVoiceSettings = {
  projectPath: "/exports/mine/exmemo-voice",
  pythonPath: "/home/xieyan/.venvs/mypythonenv/bin/python",
  ttsEngine: "edge",
  kokoroModelPath: "/exports/download/onnx/kokoro-v1.1-zh.fp16.onnx",
  kokoroVoicesPath: "/exports/download/onnx/voices-v1.1-zh.bin",
  asrModelDir: "/exports/download/asr/sherpa-onnx-paraformer-zh-small-2024-03-09",
  vadModelPath: "/exports/download/asr/silero_vad.onnx",
  asrThreads: 4,
  asrSilence: 0.6,
  showStatusButtons: true,
};

type TextKey = "projectPath" | "pythonPath" | "kokoroModelPath" | "kokoroVoicesPath" | "asrModelDir" | "vadModelPath";
type NumberKey = "asrThreads" | "asrSilence";

export class ExMemoVoiceSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: ExMemoVoicePlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "exmemo-voice" });

    new Setting(containerEl)
      .setName("在状态栏显示按钮")
      .setDesc("在底部状态栏显示朗读与语音输入按钮。关闭后仍可通过命令面板使用。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showStatusButtons).onChange(async (value) => {
          this.plugin.settings.showStatusButtons = value;
          await this.plugin.saveSettings();
          this.plugin.updateStatus();
        }),
      );

    this.textSetting("projectPath", "项目目录", "包含 play_tts.sh 与 src/asr.py 的 exmemo-voice 目录。");
    this.textSetting("pythonPath", "Python 解释器", "装有 sherpa-onnx、sounddevice、numpy、edge-tts 等依赖的解释器。");

    new Setting(containerEl)
      .setName("TTS 引擎")
      .setDesc("edge 需要联网；kokoro 完全离线。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("edge", "edge")
          .addOption("kokoro", "kokoro")
          .setValue(this.plugin.settings.ttsEngine)
          .onChange(async (value) => {
            this.plugin.settings.ttsEngine = value as TtsEngine;
            await this.plugin.saveSettings();
          }),
      );

    this.textSetting("kokoroModelPath", "Kokoro 模型", "kokoro-v1.1-zh.fp16.onnx 的路径；留空则使用脚本默认值。");
    this.textSetting("kokoroVoicesPath", "Kokoro 音色", "voices-v1.1-zh.bin 的路径；留空则使用脚本默认值。");
    this.textSetting("asrModelDir", "ASR 模型目录", "Paraformer 模型解压后的目录。");
    this.textSetting("vadModelPath", "VAD 模型", "silero_vad.onnx 的路径。");
    this.numberSetting("asrThreads", "ASR 线程数", "推理使用的线程数。");
    this.numberSetting("asrSilence", "ASR 判停时长（秒）", "停顿多久算一句话说完。");
  }

  private textSetting(key: TextKey, name: string, desc: string): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addText((text) =>
        text.setValue(this.plugin.settings[key]).onChange(async (value) => {
          this.plugin.settings[key] = value.trim();
          await this.plugin.saveSettings();
        }),
      );
  }

  private numberSetting(key: NumberKey, name: string, desc: string): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addText((text) =>
        text.setValue(String(this.plugin.settings[key])).onChange(async (value) => {
          const parsed = Number(value);
          if (Number.isFinite(parsed) && parsed > 0) {
            this.plugin.settings[key] = parsed;
            await this.plugin.saveSettings();
          }
        }),
      );
  }
}

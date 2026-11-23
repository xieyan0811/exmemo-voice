import { MarkdownView, Notice, Plugin, setIcon, type Editor } from "obsidian";
import { AsrRecognizer } from "./asr";
import { DEFAULT_SETTINGS, ExMemoVoiceSettingTab, type ExMemoVoiceSettings } from "./settings";
import { TtsPlayer } from "./tts";

const log = (message: string): void => console.log(`[exmemo-voice] ${message}`);

export default class ExMemoVoicePlugin extends Plugin {
  settings: ExMemoVoiceSettings = { ...DEFAULT_SETTINGS };
  private tts = new TtsPlayer(() => this.settings, () => this.updateStatus(), log);
  private asr = new AsrRecognizer(
    () => this.settings,
    () => this.updateStatus(),
    (text) => this.insertText(text),
    log,
  );
  private asrTarget: MarkdownView | null = null;
  private ttsEl: HTMLElement | null = null;
  private asrEl: HTMLElement | null = null;

  async onload(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
    this.addSettingTab(new ExMemoVoiceSettingTab(this.app, this));

    this.ttsEl = this.createStatusButton("朗读当前笔记或选区", () => this.toggleTts());
    this.asrEl = this.createStatusButton("开始语音输入", () => this.toggleAsr());
    this.updateStatus();

    this.addCommand({
      id: "tts-read",
      name: "朗读当前笔记或选区",
      editorCallback: (editor) => this.readAloud(editor),
    });
    this.addCommand({
      id: "tts-stop",
      name: "停止朗读",
      callback: () => this.tts.stop(),
    });
    this.addCommand({
      id: "asr-toggle",
      name: "开始/停止语音输入",
      callback: () => this.toggleAsr(),
    });
  }

  onunload(): void {
    this.stopAll();
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /**
   * 底部状态栏上的图标按钮。
   */
  private createStatusButton(label: string, onClick: () => void): HTMLElement {
    const el = this.addStatusBarItem();
    el.addClass("exmemo-voice-status-button");
    el.setAttribute("aria-label", label);
    this.registerDomEvent(el, "click", onClick);
    return el;
  }

  /**
   * 按设置显示或隐藏状态栏按钮；朗读时播放键变为停止键，录音时麦克风键变为停止键。
   */
  private updateStatusButtons(): void {
    if (!this.ttsEl || !this.asrEl) return;
    const show = this.settings.showStatusButtons;
    this.ttsEl.style.display = show ? "" : "none";
    this.asrEl.style.display = show ? "" : "none";
    if (!show) return;

    const playing = this.tts.playing;
    setIcon(this.ttsEl, playing ? "square" : "play");
    this.ttsEl.setAttribute("aria-label", playing ? "停止朗读" : "朗读当前笔记或选区");
    this.ttsEl.toggleClass("is-active", playing);

    const asrState = this.asr.state;
    setIcon(this.asrEl, asrState === "idle" ? "mic" : asrState === "loading" ? "loader" : "square");
    this.asrEl.setAttribute("aria-label", asrState === "idle" ? "开始语音输入" : "停止语音输入");
    this.asrEl.toggleClass("is-active", asrState === "listening");
    this.asrEl.toggleClass("is-loading", asrState === "loading");
  }

  private toggleTts(): void {
    if (this.tts.playing) {
      this.tts.stop();
      return;
    }
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) {
      new Notice("请先打开一篇笔记，再朗读。");
      return;
    }
    this.readAloud(view.editor);
  }

  private stopAll(): void {
    this.tts.stop();
    this.asr.stop();
  }

  /**
   * 有选区读选区，否则读全文（去掉 frontmatter）。
   */
  private readAloud(editor: Editor): void {
    const text = editor.somethingSelected()
      ? editor.getSelection()
      : stripFrontmatter(editor.getValue());
    if (!text.trim()) {
      new Notice("没有可朗读的文本。");
      return;
    }
    try {
      this.tts.play(text);
    } catch (error) {
      this.showError(error);
    }
  }

  /**
   * 记住开始时的笔记，识别结果始终写回这篇笔记。
   */
  private toggleAsr(): void {
    if (this.asr.state !== "idle") {
      this.asr.stop();
      return;
    }
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) {
      new Notice("请先打开一篇笔记，再开始语音输入。");
      return;
    }
    this.asrTarget = view;
    try {
      this.asr.start();
    } catch (error) {
      this.showError(error);
    }
  }

  /**
   * 每识别出一句，在目标笔记光标处插入一行。
   */
  private insertText(text: string): void {
    const view = this.asrTarget;
    const stillOpen = view !== null && this.app.workspace.getLeavesOfType("markdown").includes(view.leaf);
    if (!view || !stillOpen) {
      new Notice(`语音识别结果（原笔记已关闭）：${text}`, 8000);
      return;
    }
    view.editor.replaceSelection(`${text}\n`);
  }

  updateStatus(): void {
    this.updateStatusButtons();
  }

  private showError(error: unknown): void {
    new Notice(error instanceof Error ? error.message : String(error), 8000);
  }
}

function stripFrontmatter(text: string): string {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

import type { ChildProcess } from "child_process";
import { existsSync } from "fs";
import { join } from "path";
import { buildEnv, signalGroup, spawnGroup } from "./process";
import type { ExMemoVoiceSettings } from "./settings";

export type AsrState = "idle" | "loading" | "listening";

/**
 * 语音输入：启动项目里的 asr.py，它每识别出一句就向 stdout 打印一行，这里逐行交给编辑器。
 */
export class AsrRecognizer {
  state: AsrState = "idle";
  private proc: ChildProcess | null = null;

  constructor(
    private getSettings: () => ExMemoVoiceSettings,
    private onChange: () => void,
    private onText: (text: string) => void,
    private log: (message: string) => void,
  ) {}

  start(): void {
    if (this.proc) return;
    const settings = this.getSettings();
    const script = join(settings.projectPath, "src", "asr.py");
    if (!existsSync(script)) {
      throw new Error(`找不到 asr.py：${script}（请在设置中填写 exmemo-voice 项目目录）`);
    }
    if (!existsSync(settings.asrModelDir)) {
      throw new Error(`找不到 ASR 模型目录：${settings.asrModelDir}`);
    }
    if (!existsSync(settings.vadModelPath)) {
      throw new Error(`找不到 VAD 模型：${settings.vadModelPath}`);
    }

    const args = [
      script,
      "--model-dir", settings.asrModelDir,
      "--vad-model", settings.vadModelPath,
      "--threads", String(settings.asrThreads),
      "--silence", String(settings.asrSilence),
    ];
    this.log(`> ${settings.pythonPath} ${args.join(" ")}`);

    const proc = spawnGroup(settings.pythonPath, args, buildEnv({ PYTHONUNBUFFERED: "1" }));
    this.proc = proc;
    this.state = "loading";
    this.onChange();

    let pending = "";
    proc.stdout?.setEncoding("utf8");
    proc.stdout?.on("data", (chunk: string) => {
      pending += chunk;
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const line = pending.slice(0, newline).trim();
        pending = pending.slice(newline + 1);
        if (line) this.onText(line);
        newline = pending.indexOf("\n");
      }
    });

    proc.stderr?.setEncoding("utf8");
    proc.stderr?.on("data", (chunk: string) => {
      this.log(chunk.trim());
      // asr.py 打印“开始收音”表示模型已加载、麦克风已打开
      if (chunk.includes("开始收音") && this.proc === proc) {
        this.state = "listening";
        this.onChange();
      }
    });

    proc.on("error", (error) => {
      this.log(`[错误] ${error.message}`);
      this.reset(proc);
    });
    proc.on("exit", (code, signal) => {
      const rest = pending.trim();
      if (rest) this.onText(rest);
      this.log(`[结束] code=${code} signal=${signal}`);
      this.reset(proc);
    });
  }

  /**
   * 发送 SIGINT，让 asr.py 按 Ctrl+C 的方式正常退出。
   */
  stop(): void {
    const proc = this.proc;
    if (!proc) return;
    this.proc = null;
    this.state = "idle";
    this.onChange();
    signalGroup(proc, "SIGINT");
    setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) {
        signalGroup(proc, "SIGKILL");
      }
    }, 3000);
  }

  private reset(proc: ChildProcess): void {
    if (this.proc === proc) {
      this.proc = null;
      this.state = "idle";
      this.onChange();
    }
  }
}

import type { ChildProcess } from "child_process";
import { existsSync } from "fs";
import { join } from "path";
import { buildEnv, signalGroup, spawnGroup } from "./process";
import type { ExMemoVoiceSettings } from "./settings";

export type AsrState = "idle" | "loading" | "listening";

/**
 * 语音输入：启动项目里的 asr.py，它流式输出新增文字，这里收到一块就交给编辑器插入。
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
    if (!existsSync(join(settings.asrModelDir, "encoder.int8.onnx"))) {
      throw new Error(`ASR 模型目录缺少 encoder.int8.onnx：${settings.asrModelDir}`);
    }

    const args = [
      script,
      "--model-dir", settings.asrModelDir,
      "--threads", String(settings.asrThreads),
      "--silence", String(settings.asrSilence),
    ];
    this.log(`> ${settings.pythonPath} ${args.join(" ")}`);

    const proc = spawnGroup(settings.pythonPath, args, buildEnv({ PYTHONUNBUFFERED: "1" }));
    this.proc = proc;
    this.state = "loading";
    this.onChange();

    proc.stdout?.setEncoding("utf8");
    proc.stdout?.on("data", (chunk: string) => {
      // 流式输出：chunk 里是新增文字，换行表示一句结束（插入端按一行处理）
      if (chunk) this.onText(chunk);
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

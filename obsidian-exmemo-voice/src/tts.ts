import type { ChildProcess } from "child_process";
import { existsSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { buildEnv, spawnGroup, terminateGroup } from "./process";
import type { ExMemoVoiceSettings } from "./settings";

/**
 * 朗读：把文本写入临时文件，交给项目里的 play_tts.sh 合成并播放。
 * 与 VS Code 扩展 kokoro-player 使用同一条命令链路。
 */
export class TtsPlayer {
  private proc: ChildProcess | null = null;

  constructor(
    private getSettings: () => ExMemoVoiceSettings,
    private onChange: () => void,
    private log: (message: string) => void,
  ) {}

  get playing(): boolean {
    return this.proc !== null;
  }

  play(text: string): void {
    const settings = this.getSettings();
    const script = join(settings.projectPath, "play_tts.sh");
    if (!existsSync(script)) {
      throw new Error(`找不到 play_tts.sh：${script}（请在设置中填写 exmemo-voice 项目目录）`);
    }
    if (settings.ttsEngine === "kokoro" && settings.kokoroModelPath && !existsSync(settings.kokoroModelPath)) {
      throw new Error(`找不到 Kokoro 模型：${settings.kokoroModelPath}`);
    }

    // 已有朗读时先停掉，避免同时出声
    this.stop();

    const input = join(tmpdir(), `exmemo-voice-obsidian-${Date.now()}.txt`);
    writeFileSync(input, text, "utf8");

    const args = [script, input, "--engine", settings.ttsEngine];
    const extra: Record<string, string> = { EXMEMO_VOICE_PYTHON: settings.pythonPath };
    if (settings.kokoroModelPath) extra.EXMEMO_VOICE_KOKORO_MODEL = settings.kokoroModelPath;
    if (settings.kokoroVoicesPath) extra.EXMEMO_VOICE_KOKORO_VOICES = settings.kokoroVoicesPath;

    this.log(`> bash ${args.join(" ")}`);
    const proc = spawnGroup("bash", args, buildEnv(extra));
    this.proc = proc;
    this.onChange();

    proc.stdout?.on("data", (data: Buffer) => this.log(data.toString().trimEnd()));
    proc.stderr?.on("data", (data: Buffer) => this.log(data.toString().trimEnd()));

    const finish = (message: string): void => {
      rmSync(input, { force: true });
      this.log(message);
      if (this.proc === proc) {
        this.proc = null;
        this.onChange();
      }
    };
    proc.on("error", (error) => finish(`[错误] ${error.message}`));
    proc.on("exit", (code, signal) => finish(`[结束] code=${code} signal=${signal}`));
  }

  stop(): void {
    const proc = this.proc;
    if (!proc) return;
    this.proc = null;
    this.onChange();
    terminateGroup(proc, 1500);
  }
}

import type { ChildProcess } from "child_process";
import { spawn } from "child_process";
import { homedir } from "os";
import { join } from "path";

/**
 * 合并当前环境变量与 PATH。Obsidian 从桌面启动时 PATH 可能不完整，这里补上常用目录。
 */
export function buildEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const extraPath = ["/usr/local/bin", "/usr/bin", "/bin", join(homedir(), ".local", "bin")];
  return {
    ...process.env,
    PATH: [process.env.PATH, ...extraPath].filter(Boolean).join(":"),
    ...extra,
  };
}

/**
 * 启动子进程，放入独立进程组，停止时可以连同下级进程（python、音频播放器）一起结束。
 */
export function spawnGroup(command: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  return spawn(command, args, {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env,
  });
}

/**
 * 向整个进程组发送信号；进程组不存在时退回到单个进程。
 */
export function signalGroup(proc: ChildProcess, signal: NodeJS.Signals): void {
  if (proc.pid === undefined) return;
  try {
    process.kill(-proc.pid, signal);
  } catch {
    try {
      proc.kill(signal);
    } catch {
      // 进程已经退出
    }
  }
}

/**
 * 发送 SIGTERM 后等待一段时间，仍未退出则 SIGKILL。
 */
export function terminateGroup(proc: ChildProcess, graceMs: number): void {
  signalGroup(proc, "SIGTERM");
  setTimeout(() => {
    if (proc.exitCode === null && proc.signalCode === null) {
      signalGroup(proc, "SIGKILL");
    }
  }, graceMs);
}

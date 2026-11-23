const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

let child = null;       // 当前正在播放的子进程
let statusItem = null;  // 播放中显示在状态栏的“停止”按钮
let output = null;      // 输出面板，用于查看脚本日志

function activate(context) {
  output = vscode.window.createOutputChannel('exmemo-voice');

  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusItem.text = '$(debug-stop) exmemo-voice: 停止';
  statusItem.tooltip = '点击停止 exmemo-voice 朗读';
  statusItem.command = 'kokoroPlayer.stop';

  context.subscriptions.push(
    output,
    statusItem,
    vscode.commands.registerCommand('kokoroPlayer.play', playEditorContent),
    vscode.commands.registerCommand('kokoroPlayer.playFile', playFileFromExplorer),
    vscode.commands.registerCommand('kokoroPlayer.stop', () => stop(false))
  );
}

function deactivate() {
  stop(true);
}

function setPlaying(playing) {
  vscode.commands.executeCommand('setContext', 'kokoroPlayer.isPlaying', playing);
  if (playing) {
    statusItem.show();
  } else {
    statusItem.hide();
  }
}

/**
 * 读取设置：脚本路径、引擎、Kokoro 模型与音色文件路径。
 */
function getConfig() {
  const cfg = vscode.workspace.getConfiguration('kokoroPlayer');
  return {
    script: cfg.get('scriptPath', ''),
    engine: cfg.get('engine', 'edge'),
    kokoroModel: cfg.get('kokoroModelPath', ''),
    kokoroVoices: cfg.get('kokoroVoicesPath', ''),
  };
}

/**
 * 把 Kokoro 路径通过环境变量传给脚本；设置为空时脚本使用自身的默认路径。
 */
function buildEnv(cfg) {
  const env = { ...process.env };
  if (cfg.kokoroModel) {
    env.EXMEMO_VOICE_KOKORO_MODEL = cfg.kokoroModel;
  }
  if (cfg.kokoroVoices) {
    env.EXMEMO_VOICE_KOKORO_VOICES = cfg.kokoroVoices;
  }
  return env;
}

function removeQuietly(file) {
  if (file) {
    fs.rm(file, { force: true }, () => {});
  }
}

/**
 * 启动朗读脚本。filePath 是要读的文本文件；tempFile 若存在，播放结束后删除。
 */
function startPlayback(filePath, tempFile) {
  const cfg = getConfig();
  const script = cfg.script;
  if (!script || !fs.existsSync(script)) {
    vscode.window.showErrorMessage(`找不到朗读脚本：${script}（可在设置 kokoroPlayer.scriptPath 中修改）`);
    removeQuietly(tempFile);
    return;
  }
  if (cfg.engine === 'kokoro' && cfg.kokoroModel && !fs.existsSync(cfg.kokoroModel)) {
    vscode.window.showErrorMessage(`找不到 Kokoro 模型：${cfg.kokoroModel}（可在设置 kokoroPlayer.kokoroModelPath 中修改）`);
    removeQuietly(tempFile);
    return;
  }

  // 已有播放时先停掉，避免同时出声
  stop(true);

  const args = [script, filePath, '--engine', cfg.engine];
  output.appendLine(`> bash ${args.join(' ')}`);

  // detached: 脚本及其下级进程（python、音频播放器）处于独立进程组，停止时整组结束
  const proc = spawn('bash', args, {
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: buildEnv(cfg),
  });
  child = proc;
  setPlaying(true);

  proc.stdout.on('data', (d) => output.append(d.toString()));
  proc.stderr.on('data', (d) => output.append(d.toString()));

  proc.on('error', (err) => {
    output.appendLine(`[错误] ${err.message}`);
    vscode.window.showErrorMessage(`朗读启动失败：${err.message}`);
    if (child === proc) {
      child = null;
      setPlaying(false);
    }
    removeQuietly(tempFile);
  });

  proc.on('exit', (code, signal) => {
    output.appendLine(`[结束] code=${code} signal=${signal}`);
    if (child === proc) {
      child = null;
      setPlaying(false);
    }
    removeQuietly(tempFile);
  });
}

/**
 * 停止当前播放。silent 为 true 时，没有播放任务也不提示。
 */
function stop(silent) {
  const proc = child;
  if (!proc) {
    if (!silent) {
      vscode.window.showInformationMessage('当前没有正在播放的内容。');
    }
    return;
  }

  child = null;
  setPlaying(false);
  killGroup(proc, 'SIGTERM');
  output.appendLine('[停止] 已发送 SIGTERM');

  // 兜底：1.5 秒后仍未退出则强制结束
  const timer = setTimeout(() => {
    if (proc.exitCode === null && proc.signalCode === null) {
      killGroup(proc, 'SIGKILL');
    }
  }, 1500);
  proc.once('exit', () => clearTimeout(timer));
}

function killGroup(proc, signal) {
  try {
    process.kill(-proc.pid, signal); // 负数 pid 表示整个进程组
  } catch (e) {
    try {
      proc.kill(signal);
    } catch (_) {
      // 进程已经退出
    }
  }
}

/**
 * 编辑器右键：有选区读选区，没有选区读全文。内容写入临时文件后交给脚本。
 */
function playEditorContent() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage('请先打开一个文件。');
    return;
  }

  const doc = editor.document;
  const text = editor.selection.isEmpty
    ? doc.getText()
    : doc.getText(editor.selection);

  if (!text.trim()) {
    vscode.window.showWarningMessage('没有可朗读的文本。');
    return;
  }

  const tmpFile = path.join(os.tmpdir(), `exmemo-voice-${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, text, 'utf8');
  startPlayback(tmpFile, tmpFile);
}

/**
 * 资源管理器右键：直接把文件路径交给脚本。
 */
function playFileFromExplorer(uri) {
  const target = uri ? uri.fsPath : vscode.window.activeTextEditor?.document.uri.fsPath;
  if (!target) {
    vscode.window.showWarningMessage('没有可朗读的文件。');
    return;
  }
  startPlayback(target, null);
}

module.exports = {
  activate,
  deactivate,
};

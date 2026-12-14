const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

let child = null;       // 当前正在播放的子进程
let statusItem = null;  // 状态栏的朗读按钮：空闲时是播放图标，播放中变为停止图标
let output = null;      // 输出面板，用于查看脚本日志
let asrChild = null;        // 当前正在收音的 asr.py 进程
let asrStatusItem = null;   // 状态栏的语音输入按钮
let lastEditor = null;      // 最近激活过的文本编辑器，焦点不在编辑器时用它插入识别结果
let asrChain = Promise.resolve(); // 识别结果按顺序插入，避免并发编辑互相覆盖
let asrWarnedNoEditor = false;    // 本次收音已提示过“没有可插入的编辑器”，流式增量下只提示一次

function activate(context) {
  output = vscode.window.createOutputChannel('exmemo-voice');
  lastEditor = vscode.window.activeTextEditor || null;

  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  setPlayButton(false);
  statusItem.show();

  asrStatusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  asrStatusItem.command = 'exmemoVoice.asrToggle';
  setAsrRecording(false);
  asrStatusItem.show();

  context.subscriptions.push(
    output,
    statusItem,
    asrStatusItem,
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) {
        lastEditor = editor;
      }
    }),
    vscode.commands.registerCommand('exmemoVoice.play', togglePlay),
    vscode.commands.registerCommand('exmemoVoice.playFile', togglePlayFile),
    vscode.commands.registerCommand('exmemoVoice.stop', () => stop(false)),
    vscode.commands.registerCommand('exmemoVoice.asrToggle', toggleAsr)
  );
}

function deactivate() {
  stop(true);
  stopAsr();
}

function setPlaying(playing) {
  vscode.commands.executeCommand('setContext', 'exmemoVoice.isPlaying', playing);
  setPlayButton(playing);
}

/**
 * 朗读按钮只用图标，常驻在语音输入按钮旁边。播放中点击即停止。
 */
function setPlayButton(playing) {
  if (playing) {
    statusItem.text = '$(debug-stop)';
    statusItem.tooltip = '点击停止 exmemo-voice 朗读';
    statusItem.command = 'exmemoVoice.stop';
  } else {
    statusItem.text = '$(play)';
    statusItem.tooltip = 'exmemo-voice：朗读当前文件或选区';
    statusItem.command = 'exmemoVoice.play';
  }
}

/**
 * 读取设置：脚本路径、引擎、Kokoro 模型与音色文件路径。
 */
function getConfig() {
  const cfg = vscode.workspace.getConfiguration('exmemoVoice');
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

/**
 * 生成朗读命令。Linux / macOS 用 bash 运行 play_tts.sh；Windows 没有 bash，直接用 Python 运行 play_tts.py。
 */
function playerCommand(cfg, args) {
  if (process.platform === 'win32') {
    const python = vscode.workspace.getConfiguration('exmemoVoice').get('pythonPath', '')
      || process.env.EXMEMO_VOICE_PYTHON
      || 'python';
    return { cmd: python, args: [path.join(path.dirname(cfg.script), 'src', 'play_tts.py'), ...args] };
  }
  return { cmd: 'bash', args: [cfg.script, ...args] };
}

/**
 * 读取语音识别设置。asrScriptPath 留空时，取项目 src 目录下的 asr.py。
 */
function getAsrConfig() {
  const cfg = vscode.workspace.getConfiguration('exmemoVoice');
  const playScript = cfg.get('scriptPath', '');
  return {
    python: cfg.get('pythonPath', '') || process.env.EXMEMO_VOICE_PYTHON || 'python3',
    script: cfg.get('asrScriptPath', '') || path.join(path.dirname(playScript), 'src', 'asr.py'),
    modelDir: cfg.get('asrModelDir', ''),
    device: cfg.get('asrDevice', ''),
  };
}

/**
 * 返回缺失的语音识别文件；为空数组表示都存在。
 */
function missingAsrFiles(cfg) {
  if (!cfg.modelDir) {
    return ['asrModelDir 未设置'];
  }
  const files = [
    path.join(cfg.modelDir, 'encoder.int8.onnx'),
    path.join(cfg.modelDir, 'decoder.onnx'),
    path.join(cfg.modelDir, 'joiner.int8.onnx'),
    path.join(cfg.modelDir, 'tokens.txt'),
  ];
  return files.filter((f) => !fs.existsSync(f));
}

function setAsrRecording(recording) {
  vscode.commands.executeCommand('setContext', 'exmemoVoice.isRecording', recording);
  asrStatusItem.text = recording ? '$(record)' : '$(mic)';
  asrStatusItem.tooltip = recording
    ? '点击停止语音输入'
    : '点击开始语音输入，识别结果插入到光标处';
}

function toggleAsr() {
  if (asrChild) {
    stopAsr();
  } else {
    startAsr();
  }
}

/**
 * 启动 asr.py。它从麦克风收音，每识别出一句就输出一行，扩展把它插入到光标处。
 */
function startAsr() {
  if (!currentEditor()) {
    vscode.window.showWarningMessage('请先打开一个文件，再开始语音输入。');
    return;
  }

  const cfg = getAsrConfig();
  if (!fs.existsSync(cfg.script)) {
    vscode.window.showErrorMessage(`找不到 asr.py：${cfg.script}（可在设置 exmemoVoice.asrScriptPath 中修改）`);
    return;
  }
  const missing = missingAsrFiles(cfg);
  if (missing.length > 0) {
    vscode.window.showErrorMessage(`语音识别缺少文件：${missing.join('、')}。可运行 src/check_env.py 查看详情。`);
    return;
  }

  const args = [cfg.script, '--model-dir', cfg.modelDir];
  if (cfg.device) {
    args.push('--device', cfg.device);
  }
  output.appendLine(`> ${cfg.python} ${args.join(' ')}`);

  // detached: 与朗读相同，停止时整个进程组（Windows 下为进程树）结束
  const proc = spawn(cfg.python, args, {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONUNBUFFERED: '1' },
  });
  asrChild = proc;
  setAsrRecording(true);
  asrWarnedNoEditor = false;

  // 流式输出：数据块里是新增的文字，换行只表示一句结束（VS Code 里不插换行）
  proc.stdout.on('data', (d) => {
    const text = d.toString().replace(/\n/g, '');
    if (text) insertStreamChunk(text);
  });
  proc.stderr.on('data', (d) => output.append(d.toString()));

  proc.on('error', (err) => {
    output.appendLine(`[语音错误] ${err.message}`);
    vscode.window.showErrorMessage(`语音识别启动失败：${err.message}（请检查 exmemoVoice.pythonPath）`);
    if (asrChild === proc) {
      asrChild = null;
      setAsrRecording(false);
    }
  });

  proc.on('exit', (code, signal) => {
    output.appendLine(`[语音结束] code=${code} signal=${signal}`);
    if (asrChild === proc) {
      asrChild = null;
      setAsrRecording(false);
    }
    if (code !== 0 && !proc.exmemoStopping) {
      vscode.window.showErrorMessage('语音识别异常退出，请查看 exmemo-voice 输出面板。');
    }
  });
}

/**
 * 停止收音：先发 SIGINT（asr.py 会正常退出），2 秒后仍未退出则强制结束。
 */
function stopAsr() {
  const proc = asrChild;
  if (!proc) {
    return;
  }
  asrChild = null;
  proc.exmemoStopping = true;
  setAsrRecording(false);
  killGroup(proc, 'SIGINT');
  output.appendLine('[语音停止] 已发送 SIGINT');

  const timer = setTimeout(() => {
    if (proc.exitCode === null && proc.signalCode === null) {
      killGroup(proc, 'SIGKILL');
    }
  }, 2000);
  proc.once('exit', () => clearTimeout(timer));
}

/**
 * 当前用于插入文字的编辑器：优先当前活动编辑器，焦点在输出面板等地方时用最近一次的编辑器。
 */
function currentEditor() {
  const active = vscode.window.activeTextEditor;
  if (active) {
    return active;
  }
  if (lastEditor && !lastEditor.document.isClosed) {
    return lastEditor;
  }
  return null;
}

/**
 * 接收流式识别出来的新增文字，排队按序插入光标处。
 */
function insertStreamChunk(text) {
  asrChain = asrChain
    .then(() => insertAtCursor(text, false))
    .catch((err) => output.appendLine(`[插入失败] ${err.message}`));
}

/**
 * 在编辑器光标处插入文字（有选区则替换选区），并把光标移到文字末尾。
 * addSpace 只给整句用：流式增量是一小块一小块，不能按首尾字符补空格，否则会把英文单词切开。
 */
async function insertAtCursor(text, addSpace = true) {
  const editor = currentEditor();
  if (!editor) {
    if (!asrWarnedNoEditor) {
      asrWarnedNoEditor = true;
      output.appendLine(`[提示] 没有可插入的编辑器，识别内容：${text}`);
    }
    return;
  }

  const doc = editor.document;
  const sel = editor.selection;
  const start = doc.offsetAt(sel.start);

  // 光标前后都是英文字母或数字时补一个空格，避免两句英文粘在一起
  let insert = text;
  if (addSpace && sel.start.character > 0) {
    const before = doc.getText(new vscode.Range(sel.start.line, sel.start.character - 1, sel.start.line, sel.start.character));
    if (/[A-Za-z0-9]$/.test(before) && /^[A-Za-z0-9]/.test(text)) {
      insert = ` ${text}`;
    }
  }

  const ok = await editor.edit((eb) => eb.replace(sel, insert));
  if (ok) {
    const end = doc.positionAt(start + insert.length);
    editor.selection = new vscode.Selection(end, end);
  }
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
    vscode.window.showErrorMessage(`找不到朗读脚本：${script}（可在设置 exmemoVoice.scriptPath 中修改）`);
    removeQuietly(tempFile);
    return;
  }
  if (cfg.engine === 'kokoro' && cfg.kokoroModel && !fs.existsSync(cfg.kokoroModel)) {
    vscode.window.showErrorMessage(`找不到 Kokoro 模型：${cfg.kokoroModel}（可在设置 exmemoVoice.kokoroModelPath 中修改）`);
    removeQuietly(tempFile);
    return;
  }

  // 已有播放时先停掉，避免同时出声
  stop(true);

  const { cmd, args } = playerCommand(cfg, [filePath, '--engine', cfg.engine]);
  output.appendLine(`> ${cmd} ${args.join(' ')}`);

  // detached: 脚本及其下级进程（python、音频播放器）处于独立进程组，停止时整组结束
  const proc = spawn(cmd, args, {
    detached: true,
    windowsHide: true,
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
  if (process.platform === 'win32') {
    // Windows 没有进程组，用 taskkill /T 结束整棵进程树
    spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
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

/**
 * 朗读入口只保留一个：正在播放则停止，否则开始朗读编辑器内容。
 */
function togglePlay() {
  if (child) {
    stop(true);
  } else {
    playEditorContent();
  }
}

/**
 * 资源管理器入口同样是开始 / 停止切换。
 */
function togglePlayFile(uri) {
  if (child) {
    stop(true);
  } else {
    playFileFromExplorer(uri);
  }
}

module.exports = {
  activate,
  deactivate,
};

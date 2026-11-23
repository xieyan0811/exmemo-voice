# exmemo-voice 的 Windows 安装脚本：在 BinDir 下生成 exmemo-voice.cmd，之后可在命令行直接运行 exmemo-voice 文件.txt。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File install.ps1
#   powershell -ExecutionPolicy Bypass -File install.ps1 -BinDir "C:\tools"
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall
#
# Python 解释器取自环境变量 EXMEMO_VOICE_PYTHON；未设置时使用 python。
# 注意：本脚本尚未在 Windows 实机验证。

param(
    [string]$BinDir = (Join-Path $HOME 'bin'),
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PlayScript = Join-Path (Join-Path $ProjectDir 'src') 'play_tts.py'
$Target = Join-Path $BinDir 'exmemo-voice.cmd'

if ($Uninstall) {
    if (-not (Test-Path $Target)) {
        Write-Host "没有找到 $Target，无需卸载。"
        exit 0
    }
    # 只删除指向本项目的命令，避免误删其他文件
    $content = Get-Content -Raw $Target
    if ($content -like "*$PlayScript*") {
        Remove-Item $Target
        Write-Host "已删除 $Target"
    } else {
        Write-Host "$Target 不是指向本项目的命令，未删除。"
    }
    exit 0
}

if (-not (Test-Path $PlayScript)) {
    Write-Error "找不到 play_tts.py：$PlayScript"
}

# 不覆盖不是本项目生成的同名文件
if (Test-Path $Target) {
    $existing = Get-Content -Raw $Target
    if ($existing -notlike '*exmemo-voice*') {
        Write-Error "$Target 已存在且不是 exmemo-voice 生成的，请换一个 -BinDir 或手动处理。"
    }
}

$python = if ($env:EXMEMO_VOICE_PYTHON) { $env:EXMEMO_VOICE_PYTHON } else { 'python' }

New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
$cmd = "@echo off`r`n`"$python`" `"$PlayScript`" %*`r`n"
Set-Content -Path $Target -Value $cmd -Encoding ASCII

Write-Host "已生成 $Target"
Write-Host "解释器：$python"
Write-Host "用法：exmemo-voice 文件.txt --engine edge"

$pathDirs = ($env:Path -split ';') | ForEach-Object { $_.TrimEnd('\') }
if ($pathDirs -notcontains $BinDir.TrimEnd('\')) {
    Write-Host "提示：$BinDir 不在 PATH 中，请将其加入用户环境变量 PATH 后重新打开终端。"
}

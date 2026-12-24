import { execFile } from 'node:child_process';
import path from 'node:path';
import { GameError, ErrorCode } from './core/errors.mjs';

const CANCEL = '__CANCEL__';

function folderScript() {
  return [
    'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$owner.ShowInTaskbar = $false',
    '$owner.Visible = $false',
    '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
    "$dialog.Description = '选择本地游戏文件夹'",
    '$dialog.ShowNewFolderButton = $false',
    '$result = $dialog.ShowDialog($owner)',
    "if ($result -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.WriteLine($dialog.SelectedPath) } else { [Console]::Out.WriteLine('__CANCEL__') }",
  ].join('\n');
}

function fileScript() {
  return [
    'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$owner.ShowInTaskbar = $false',
    '$owner.Visible = $false',
    '$dialog = New-Object System.Windows.Forms.OpenFileDialog',
    "$dialog.Title = '选择游戏文件'",
    "$dialog.Filter = '游戏与脚本文件|*.exe;*.pck;*.rpa;*.xp3;*.dat;*.rpy;*.ks;*.json;*.csv;*.txt;*.po|所有文件|*.*'",
    '$result = $dialog.ShowDialog($owner)',
    "if ($result -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.WriteLine($dialog.FileName) } else { [Console]::Out.WriteLine('__CANCEL__') }",
  ].join('\n');
}

/** 默认执行器：Windows PowerShell（STA + WinForms）。测试可注入 runner。 */
export function defaultRunner(script, { timeoutMs = 180000 } = {}) {
  return new Promise((resolve) => {
    execFile(
      process.env.DSH_POWERSHELL || 'powershell.exe',
      ['-NoProfile', '-STA', '-Command', '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n' + script],
      { windowsHide: true, timeout: timeoutMs },
      (error, stdout) => resolve({ error, stdout: String(stdout ?? '') }),
    );
  });
}

/**
 * 打开系统原生选择器，返回 { canceled } 或 { path }。
 * 只在 Windows 上可用；其它平台给出明确错误，让作者手填路径。
 */
export async function pickPath({ kind = 'folder', timeoutMs = 180000, runner = defaultRunner } = {}) {
  if (process.platform !== 'win32') {
    throw new GameError(ErrorCode.UNSUPPORTED_ENGINE, '当前平台不支持原生选择器，请手动粘贴路径');
  }
  const script = kind === 'file' ? fileScript() : folderScript();
  const { error, stdout } = await runner(script, { timeoutMs });
  if (error?.killed) throw new GameError(ErrorCode.IO_ERROR, '选择器等待超时，请重试或手动粘贴路径');

  if (error) throw new GameError(ErrorCode.IO_ERROR, '无法打开系统选择器，请重试或手动粘贴路径');
  const output = String(stdout || '').trim();
  if (output === CANCEL) return { kind, canceled: true };

  const candidate = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).pop();
  if (!candidate || !path.isAbsolute(candidate)) {
    throw new GameError(ErrorCode.IO_ERROR, `选择器返回的路径不可用：${candidate ?? '(空)'}`);
  }
  return { kind, canceled: false, path: candidate };
}

export { CANCEL };

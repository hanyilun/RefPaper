import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { InputError } from './store.mjs';

const run = promisify(execFile);
const script = `
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$owner = New-Object System.Windows.Forms.Form
try {
  $owner.TopMost = $true
  if ($env:MDB_PICKER_LANG -eq 'en') {
    $dialog.Title = 'Open a board'
    $dialog.Filter = 'Board file (board.json)|board.json'
  } else {
    $dialog.Title = '打开画板存档'
    $dialog.Filter = '画板存档 (board.json)|board.json'
  }
  $dialog.InitialDirectory = $env:MDB_PICKER_DIRECTORY
  $dialog.RestoreDirectory = $true
  if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Write($dialog.FileName)
  }
} finally {
  $dialog.Dispose()
  $owner.Dispose()
}
`;

export async function chooseBoardFile(directory, signal, english = false) {
  if (process.platform !== 'win32') throw new InputError('请粘贴存档目录或 board.json 的完整路径。');
  try {
    const { stdout } = await run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64'),
    ], { windowsHide: true, encoding: 'utf8', signal, env: { ...process.env, MDB_PICKER_DIRECTORY: directory, MDB_PICKER_LANG: english ? 'en' : 'zh' } });
    return stdout || null;
  } catch {
    throw new InputError('未能打开文件选择窗口。可以粘贴存档目录或 board.json 的完整路径。', 503);
  }
}

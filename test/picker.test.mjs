import test from 'node:test';
import assert from 'node:assert/strict';
import { pickPath, CANCEL } from '../lib/picker.mjs';

test('选择器：返回绝对路径', async () => {
  const result = await pickPath({
    kind: 'folder',
    runner: async () => ({ error: null, stdout: `D:\\Games\\雾港\r\n` }),
  });
  assert.equal(result.canceled, false);
  assert.equal(result.path, 'D:\\Games\\雾港');
});

test('选择器：取消返回 canceled', async () => {
  const result = await pickPath({ kind: 'file', runner: async () => ({ error: null, stdout: `${CANCEL}\r\n` }) });
  assert.equal(result.canceled, true);
});

test('选择器：超时与非法路径给明确错误', async () => {
  await assert.rejects(
    () => pickPath({ runner: async () => ({ error: { killed: true }, stdout: '' }) }),
    (error) => error.code === 'IO_ERROR',
  );
  await assert.rejects(
    () => pickPath({ runner: async () => ({ error: null, stdout: 'not-a-path' }) }),
    (error) => error.code === 'IO_ERROR',
  );
});

test('选择器：脚本包含文件夹/文件两种对话框', async () => {
  const seen = [];
  await pickPath({ kind: 'folder', runner: async (script) => { seen.push(script); return { error: null, stdout: CANCEL }; } });
  await pickPath({ kind: 'file', runner: async (script) => { seen.push(script); return { error: null, stdout: CANCEL }; } });
  assert.match(seen[0], /FolderBrowserDialog/);
  assert.match(seen[1], /OpenFileDialog/);
});

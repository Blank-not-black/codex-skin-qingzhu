import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseReceipt, waitForLaunch, watchLauncher } from '../src/runtime/host.mjs';

function helper() {
  return Object.assign(new EventEmitter(), { stdout: new PassThrough() });
}

test('closing the tray control pipe aborts only the skin session', async () => {
  const controller = new AbortController();
  const input = new PassThrough();
  watchLauncher(input, controller);
  assert.equal(controller.signal.aborted, false);
  input.end();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controller.signal.aborted, true);
});

test('ordinary desktop logs and inherited stdout cannot masquerade as a verified launch', { timeout: 2000 }, async () => {
  const child = helper();
  const ready = waitForLaunch(child);
  child.stdout.write('Starting application...\n{"port":39120,"owner":1234}\r\n');
  child.emit('exit', 0);
  await ready;
  const record = { id: 'a'.repeat(32), owner: 1234, port: 39120 };
  assert.deepEqual(parseReceipt(JSON.stringify(record), record.id), record);
  assert.throws(() => parseReceipt(JSON.stringify(record), 'b'.repeat(32)));
  for (const bad of [{ port: 1 }, { port: 65536 }, { owner: -1 }, { id: 'invalid' }, { other: 'field' }]) {
    assert.throws(() => parseReceipt(JSON.stringify({ ...record, ...bad })));
  }
  child.stdout.destroy();
});

test('a busy client or failed helper prevents connecting', async () => {
  for (const [code, output, reason] of [
    [23, '', /CODEX_ALREADY_RUNNING/],
    [1, '{"port":39120,"owner":1234}', /verification failed/]
  ]) {
    const child = helper();
    const ready = waitForLaunch(child);
    child.stdout.write(output + '\n');
    child.emit('exit', code);
    await assert.rejects(ready, reason);
    child.stdout.destroy();
  }
});

test('the old isolated profile flag cannot silently start the current profile', () => {
  const entry = fileURLToPath(new URL('../src/runtime/windows.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [entry, '--experimental'], { encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /start:current/);
});

test('Windows launch policy, with no app activation', { skip: process.platform !== 'win32' }, () => {
  const script = fileURLToPath(new URL('./windows-profile.ps1', import.meta.url));
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', script],
    { windowsHide: true, timeout: 10000 });
});

test('GUI bootstrap runs a hidden check without invoking the desktop entry', { skip: process.platform !== 'win32' }, () => {
  const project = fileURLToPath(new URL('../', import.meta.url));
  mkdirSync(join(project, 'build'), { recursive: true });
  const dir = mkdtempSync(join(project, 'build', 'launcher-check-'));
  const exe = join(dir, 'CodexAnimeSkin.exe');
  const cwd = join(dir, 'versions', '0.0.1');
  mkdirSync(join(cwd, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'current.txt'), '0.0.1\n' + process.execPath + '\n');
  writeFileSync(join(cwd, 'scripts', 'check.mjs'), [
    "import { writeFileSync } from 'node:fs';",
    'if (process.stdin.isTTY || process.stdout.isTTY || process.stderr.isTTY) process.exit(3);',
    "writeFileSync('checked', 'ok');"
  ].join('\n'));
  const opts = { windowsHide: true, timeout: 20000 };
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File',
    join(project, 'scripts', 'build-launcher.ps1'), '-OutputPath', exe], opts);
  const file = readFileSync(exe);
  assert.equal(file.readUInt16LE(file.readUInt32LE(0x3c) + 24 + 68), 2, 'Windows GUI subsystem');
  execFileSync(exe, ['--check'], opts);
  assert.equal(readFileSync(join(cwd, 'checked'), 'utf8'), 'ok');
  assert.equal(spawnSync(exe, ['--unknown'], opts).status, 2);
});

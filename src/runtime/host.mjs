import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { checkActivation } from '../adapter/bundle.mjs';

const exec = promisify(execFile);
const helper = fileURLToPath(new URL('./windows-host.ps1', import.meta.url));

function powershell() {
  if (process.platform !== 'win32') throw new Error('Windows x64 only');
  return join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
}

const args = ['-NoProfile', '-NonInteractive', '-File', helper, '-Action'];

export async function discover() {
  const { stdout } = await exec(powershell(), [...args, 'Discover'],
    { windowsHide: true, timeout: 60000, encoding: 'utf8' });
  return JSON.parse(stdout.trim());
}

// Only the independent verification helper returns data. The application can
// inherit its parent's output handles and write its own startup messages.
export async function waitForLaunch(child) {
  const [code] = await once(child, 'exit');
  if (code === 23) throw new Error('CODEX_ALREADY_RUNNING');
  if (code !== 0) throw new Error('Application launch verification failed');
}

export function parseReceipt(value, expectedId) {
  const record = JSON.parse(value);
  if (!record || Object.keys(record).sort().join() !== 'id,owner,port' ||
      typeof record.id !== 'string' || !/^[0-9a-f]{32}$/.test(record.id) ||
      (expectedId && record.id !== expectedId) ||
      !Number.isSafeInteger(record.owner) || record.owner < 1 ||
      !Number.isInteger(record.port) || record.port < 1024 || record.port > 65535) {
    throw new Error('Invalid application launch receipt');
  }
  return record;
}

export async function launch(app) {
  const id = app.running ? undefined : randomBytes(16).toString('hex');
  let active = app;
  const parameters = () => ['-ExpectedRoot', active.root, ...(id ? ['-RequestId', id] : [])];
  if (id) {
    await waitForLaunch(spawn(powershell(), [...args, 'Launch', ...parameters()],
      { windowsHide: true, timeout: 60000, stdio: 'ignore' }));
    active = await discover();
    await checkActivation(app, active);
  }
  try {
    const { stdout } = await exec(powershell(), [...args, 'Verify', ...parameters()],
      { windowsHide: true, timeout: 15000, encoding: 'utf8' });
    return { ...parseReceipt(stdout, id), root: active.root };
  } catch (error) {
    if (error.code === 23 && app.running) throw new Error('CODEX_ALREADY_RUNNING');
    throw new Error('Application handoff rejected');
  }
}

export async function completeLaunch(root, id) {
  await exec(powershell(), [...args, 'Complete', '-ExpectedRoot', root, '-RequestId', id],
    { windowsHide: true, timeout: 12000 });
}

// The tray app owns the write end. A graceful stop and a lost parent both close it.
export function watchLauncher(input, controller) {
  const stop = () => controller.abort();
  input.once('end', stop);
  input.once('error', stop);
  input.once('close', stop);
  input.resume();
}

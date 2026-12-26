import { randomBytes } from 'node:crypto';
import { lstat, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { inspectDesktop } from '../adapter/bundle.mjs';
import { completeLaunch, discover, launch, watchLauncher } from './host.mjs';
import { watchPet } from './pet.mjs';
import { maintainSession, localJson, validateEndpoint } from './session.mjs';
import { loadSkin, rendererSource } from './theme.mjs';

const args = process.argv.slice(2);
const background = args.length === 2 && args[0] === '--current-profile' && args[1] === '--background';
let stage = 25;

// Keep one sanitized event, without URLs, window IDs, paths or exception text.
async function recordRetry(reason, attempt) {
  const dir = join(process.env.LOCALAPPDATA, 'CodexAnimeSkin');
  if (!(await lstat(dir)).isDirectory()) return;
  const dest = join(dir, 'last-recovery.json');
  const temp = dest + '.' + randomBytes(8).toString('hex') + '.tmp';
  await writeFile(temp, JSON.stringify({ time: new Date(), reason, attempt }), { flag: 'wx' });
  await rename(temp, dest);
}

async function main() {
  const [flag, theme = 'aobuta', ...extra] = background ? args.slice(0, 1) : args;
  if (flag !== '--current-profile' || theme.startsWith('-') || extra.length) {
    throw new Error('请用 npm run start:current [-- theme-id] 显式选择当前配置。');
  }
  const controller = new AbortController();
  if (background) {
    if (process.stdin.isTTY) throw new Error('后台模式请使用开始菜单入口。');
    watchLauncher(process.stdin, controller);
  }
  const app = await discover();
  if (typeof app.running !== 'boolean' || (app.running && !background)) throw new Error('CODEX_ALREADY_RUNNING');
  stage = 24;
  const report = await inspectDesktop(app);
  if (!background && report.compatibility === 'compatible-update') {
    console.log('已识别同一主版本的更新，静态检查通过。显示主题前将核对窗口布局。');
  }
  stage = 25;
  const session = randomBytes(16).toString('hex');
  const skin = await loadSkin(theme);
  if (controller.signal.aborted) return;
  process.once('SIGINT', () => controller.abort());
  process.once('SIGTERM', () => controller.abort());
  if (!background) console.log('青猪 · 放学以后 | 使用现有 Codex 配置。仅在可信电脑上使用，本机调试通道会随客户端保持开放。');
  let launched = false;
  let installed = false;
  try {
    stage = 26;
    const { port, id, root } = await launch(app);
    launched = true;
    if (!background) console.log('已确认新启动的客户端。请保留这个终端，Ctrl+C 可撤去主题。');
    stage = 27;
    const browser = validateEndpoint((await localJson(port, '/json/version')).webSocketDebuggerUrl, port, 'browser');
    const makeSource = enabled => {
      if (!installed) stage = 28;
      return rendererSource(skin, session, enabled);
    };
    const pet = new AbortController();
    let watcher;
    await maintainSession(port, browser, makeSource, session, controller.signal, status => {
      if (!installed) {
        watcher = watchPet(port, browser, session, pet.signal).catch(() => {});
        completeLaunch(root, id).catch(() => {
          // Cleanup is best effort. Verification independently expires after five minutes.
          if (!background) console.warn('启动凭据将自动过期。');
        });
      }
      installed = true;
      stage = 30;
      console.log('Theme:', status);
    }, (reason, attempt) => {
      console.log('Theme: recovering');
      if (background) recordRetry(reason, attempt).catch(() => {});
      else console.warn('主题重新连接', reason, attempt);
    }).finally(() => {
      pet.abort();
      return watcher;
    });
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    if (launched && !background) console.log('如 Codex 仍在运行，保存进度后从托盘退出即可关闭调试端口。');
  }
}

main().catch(async error => {
  const detail = error.stderr?.trim() || error.message;
  if (background) {
    // Only fixed exit codes and renderer states cross into the desktop notification UI.
    process.exitCode = detail.includes('CODEX_ALREADY_RUNNING') ? 23 :
      /Unsupported (Store package|app version)|Windows package mismatch|Missing renderer markers/.test(detail) ? 24 :
      detail === 'Theme asset decoding failed' ? 29 : detail === 'Application handoff rejected' ? 31 : stage;
    return;
  }
  if (detail.includes('CODEX_ALREADY_RUNNING')) {
    console.error('Codex 正在运行或启动中。请等任务完成后从系统托盘退出，再打开主题入口。当前窗口未改动。');
  } else {
    console.error(detail);
    console.error('如果本次已打开 Codex，请保存进度后从托盘退出，以关闭调试端口。');
  }
  process.exitCode = 1;
  if (process.stdin.isTTY && !process.env.npm_lifecycle_event) {
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try { await terminal.question('按回车关闭此提示。'); } finally { terminal.close(); }
  }
}).finally(() => {
  if (background) process.stdin.destroy();
});

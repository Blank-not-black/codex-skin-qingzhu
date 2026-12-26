// Read only the two archive headers, package.json and renderer JS. Never execute package code.
import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const target = JSON.parse(await readFile(new URL('./windows.json', import.meta.url)));

async function inspectArchive(path, visit) {
  const file = await open(path, 'r');
  try {
    const read = async (offset, length) => {
      if (!Number.isSafeInteger(length) || length < 1 || length > 64 * 1024 * 1024 ||
          !Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid ASAR bounds');
      const bytes = Buffer.alloc(length);
      const { bytesRead } = await file.read(bytes, 0, length, offset);
      if (bytesRead !== length) throw new Error('Truncated ASAR');
      return bytes;
    };
    const prefix = await read(0, 16);
    const base = 8 + prefix.readUInt32LE(4);
    const size = prefix.readUInt32LE(12);
    if (base < 16 + size) throw new Error('Invalid ASAR header');
    const { files } = JSON.parse(await read(16, size));
    return await visit(files, entry => read(base + Number(entry.offset), entry.size));
  } finally {
    await file.close();
  }
}

// Store builds and app builds have different suffixes. Only their first two
// components identify the same release line. Compare components numerically.
function supportedVersion(value, baseline, label, limit) {
  const base = baseline.split('.').map(Number);
  const parts = typeof value === 'string' ? value.split('.').map(Number) : [];
  if (parts.length === base.length && parts.every(n => Number.isSafeInteger(n) && n >= 0 && n <= limit) &&
      parts.join('.') === value && parts[0] === base[0]) {
    const changed = parts.findIndex((n, i) => n !== base[i]);
    if (changed === -1 || parts[changed] > base[changed]) return parts;
  }
  throw new Error('Unsupported ' + label);
}

export function classifyVersions(packageVersion, appVersion) {
  const pkg = supportedVersion(packageVersion, target.packageVersion, 'Store package version', 65535);
  const app = supportedVersion(appVersion, target.appVersion, 'app version', Number.MAX_SAFE_INTEGER);
  if (pkg[0] !== app[0] || pkg[1] !== app[1]) throw new Error('Windows package mismatch');
  return packageVersion === target.packageVersion && appVersion === target.appVersion
    ? 'baseline' : 'compatible-update';
}

// An explicit resources directory is useful for offline diagnostics. The
// launcher always goes through inspectDesktop and requires both versions.
export async function inspectDesktop(app) {
  if (typeof app?.version !== 'string') throw new Error('Windows package mismatch');
  return inspectBundle(join(app.root, 'app', 'resources'), app.version);
}

// Both records must come from the signed-package discovery helper. A pending
// update can swap the package directory between preflight and process creation.
export async function checkActivation(before, after) {
  if (!before.appAlias || before.appAlias !== after.appAlias || !after.running) {
    throw new Error('Windows package mismatch');
  }
  if (before.root === after.root && before.version === after.version) return;
  if (before.root === after.root || before.version === after.version) throw new Error('Windows package mismatch');
  supportedVersion(after.version, before.version, 'Store package version', 65535);
  await inspectDesktop(after);
}

export async function inspectBundle(resources, packageVersion) {
  const appVersion = await inspectArchive(join(resources, 'app.asar'), async (files, read) =>
    JSON.parse(await read(files['package.json'])).version);
  let compatibility = 'resources-only';
  if (packageVersion === undefined) {
    supportedVersion(appVersion, target.appVersion, 'app version', Number.MAX_SAFE_INTEGER);
  } else {
    compatibility = classifyVersions(packageVersion, appVersion);
  }
  const required = new Set(['data-app-shell-active-page', 'data-app-shell-main-surface',
    'data-app-shell-titlebar', 'data-codex-composer-root', 'data-composer-placement',
    'data-composer-body', 'data-composer-input', 'data-pip-anchor-host', 'codex-main-thread',
    'data-thread-scroll-footer', 'thread-scroll-container', 'data-thread-user-message-navigation-content',
    'data-mcp-app-portal-target', 'data-pip-obstacle', 'data-app-shell-focus-area', 'thread-footer']);
  const total = required.size;
  // Older compatible packages can lack Dot or docked summaries. Report those
  // markers independently so they never disable a working main conversation.
  const optional = {
    dot: ['data-dot-composer', 'messaging-root', 'thread-pane', 'conversation-viewport', 'messages-scroll', 'message-list'],
    summary: ['data-summary-panel-variant', 'thread-summary-panel', 'data-thread-summary-card-host']
  };
  const pending = new Set([...required, ...Object.values(optional).flat()]);
  await inspectArchive(join(resources, 'webview.asar'), async (files, read) => {
    async function scan(tree) {
      for (const [name, entry] of Object.entries(tree)) {
        if (!pending.size) break;
        if (entry.files) await scan(entry.files);
        else if (name.endsWith('.js') && !entry.unpacked && entry.size) {
          const src = (await read(entry)).toString();
          for (const token of pending) {
            if (new RegExp('(^|[^a-z0-9_-])' + token + '(?![a-z0-9_-])', 'i').test(src)) {
              pending.delete(token);
              required.delete(token);
            }
          }
        }
      }
    }
    await scan(files);
  });
  if (required.size) throw new Error('Missing renderer markers: ' + [...required].join(', '));
  const optionalMarkers = Object.fromEntries(Object.entries(optional).map(([name, tokens]) =>
    [name, tokens.every(token => !pending.has(token))]));
  return { packageVersion, appVersion, compatibility, requiredMarkers: total, optionalMarkers, verification: 'static-only' };
}

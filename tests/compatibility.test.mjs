import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkActivation, classifyVersions, inspectBundle, inspectDesktop, target } from '../src/adapter/bundle.mjs';

test('activation refuses a changed alias, relocated build, inactive app or downgrade', async () => {
  const before = { version: '26.1212.5555.0', appAlias: 'registered', root: 'old' };
  const same = { ...before, running: true };
  await checkActivation(before, same);
  for (const change of [{ appAlias: 'different' }, { root: 'moved' }, { running: false },
    { version: '26.1215.2850.0' }, { version: '26.1212.4238.0', root: 'older' }]) {
    await assert.rejects(checkActivation(before, { ...same, ...change }), /Unsupported|mismatch/);
  }
});

test('store revisions, patch builds and newer matching minor versions are candidates', () => {
  assert.equal(classifyVersions(target.packageVersion, target.appVersion), 'baseline');
  for (const [pkg, app] of [
    ['26.1212.4238.1', '26.1212.32238'],
    ['26.1212.4240.0', '26.1212.32241'],
    ['26.1212.10000.0', '26.1212.100000'],
    ['26.1213.1.0', '26.1213.1']
  ]) assert.equal(classifyVersions(pkg, app), 'compatible-update');
});

test('reject downgrades, mismatched releases, new major versions and malformed metadata', () => {
  for (const [pkg, app] of [
    ['26.1212.4237.9', '26.1212.32239'],
    ['26.1212.4240.0', '26.1212.32237'],
    ['26.1213.1.0', '26.1212.32239'],
    ['26.1212.4240.0', '26.1213.1'],
    ['27.1.1.0', '27.1.1'],
    ['26.1212.4240.0', '27.1212.32239'],
    ['26.1212.65536.0', '26.1212.32238'],
    ['26.1212.4240', '26.1212.32239'],
    ['26.1213.1.0', '26.1213.9007199254740992'],
    ['26.1213.1.0', '26.1213.1-beta'],
    ['26.1213.1.0', '26.1213.01'],
    ['26.1213.1.0', '26.1213.1\n'],
    [null, null], [undefined, target.appVersion], [target.packageVersion, {}]
  ]) assert.throws(() => classifyVersions(pkg, app), /Unsupported|mismatch/);
});

// Minimal archives contain only synthetic version metadata and inert marker strings.
function archive(name, data) {
  const bytes = Buffer.from(data);
  const header = Buffer.from(JSON.stringify({ files: { [name]: { offset: '0', size: bytes.length } } }));
  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4);
  prefix.writeUInt32LE(header.length + 8, 4);
  prefix.writeUInt32LE(header.length + 4, 8);
  prefix.writeUInt32LE(header.length, 12);
  return Buffer.concat([prefix, header, bytes]);
}

const markers = [
  'data-app-shell-active-page', 'data-app-shell-main-surface', 'data-app-shell-focus-area',
  'data-app-shell-titlebar', 'data-codex-composer-root', 'data-composer-placement',
  'data-composer-body', 'data-composer-input', 'data-pip-anchor-host', 'codex-main-thread',
  'data-thread-scroll-footer', 'thread-scroll-container', 'data-thread-user-message-navigation-content',
  'data-mcp-app-portal-target', 'data-pip-obstacle', 'thread-footer'
];

test('a compatible update still requires all renderer markers before startup', async t => {
  const root = await mkdtemp(join(tmpdir(), 'cas-bundle-'));
  const resources = join(root, 'app', 'resources');
  const store = { root, version: '26.1213.1.0' };
  const app = join(resources, 'app.asar'), ui = join(resources, 'webview.asar');
  await mkdir(resources, { recursive: true });
  t.after(async () => {
    for (const file of [app, ui]) await rm(file, { force: true });
    for (const dir of [resources, join(root, 'app'), root]) await rmdir(dir);
  });
  await writeFile(app, archive('package.json', JSON.stringify({ version: '26.1213.12' })));
  await writeFile(ui, archive('renderer.js', markers.join(' ')));
  const report = await inspectDesktop(store);
  const before = { root: 'old-store-directory', appAlias: 'registered', version: target.packageVersion };
  const activated = { ...store, appAlias: before.appAlias, running: true };
  await checkActivation(before, activated);
  assert.equal(report.compatibility, 'compatible-update');
  assert.equal(report.requiredMarkers, markers.length);
  assert.deepEqual(report.optionalMarkers, { dot: false, summary: false });
  await writeFile(ui, archive('renderer.js', [...markers, 'data-dot-composer', 'messaging-root',
    'thread-pane', 'conversation-viewport', 'messages-scroll', 'message-list',
    'data-summary-panel-variant', 'thread-summary-panel', 'data-thread-summary-card-host'].join(' ')));
  assert.deepEqual((await inspectDesktop(store)).optionalMarkers, { dot: true, summary: true });
  assert.equal(report.verification, 'static-only');
  assert.equal((await inspectBundle(resources)).compatibility, 'resources-only');
  await assert.rejects(inspectDesktop({ root }), /Windows package mismatch/);
  await assert.rejects(inspectDesktop({ root, version: target.packageVersion }), /Windows package mismatch/);
  for (const token of markers) {
    const changed = markers.map(x => x === token ? x + '-renamed' : x);
    await writeFile(ui, archive('renderer.js', changed.join(' ')));
    await assert.rejects(inspectDesktop(store), new RegExp('Missing renderer markers: ' + token));
  }
  await writeFile(ui, archive('renderer.txt', markers.join(' ')));
  await assert.rejects(inspectDesktop(store), /Missing renderer markers/);
  await assert.rejects(checkActivation(before, activated), /Missing renderer markers/);
  await writeFile(ui, Buffer.alloc(7));
  await assert.rejects(inspectDesktop(store), /Truncated ASAR/);
});

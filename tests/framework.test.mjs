import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { loadSkin, rendererSource, validateTheme, themeRules } from '../src/runtime/theme.mjs';
import { sceneGeometry, freeSlot } from '../src/renderer/geometry.mjs';
import { target } from '../src/adapter/bundle.mjs';

const skin = await loadSkin('aobuta');

test('one scene, one native palette and no executable theme content', async () => {
  const code = (await readFile(new URL('../themes/aobuta/codex-theme.txt', import.meta.url), 'utf8')).trim();
  const { theme, variant } = JSON.parse(code.slice('codex-theme-v1:'.length));
  assert.equal(variant, 'dark');
  assert.equal(theme.surface, skin.theme.palette.surface);
  assert.equal(skin.theme.scene.label, '图书馆');
  assert.equal(skin.resources.scene.type, 'image/png');
  assert.equal(Object.values(skin.resources).filter(x => x.type === 'image/png').length, 1);
  assert.equal(skin.selectors.activePage, target.selectors.activePage);
  const source = rendererSource(skin, '1'.repeat(32));
  new Script(source);
  assert.doesNotMatch(source, /STARRY|__BOCCHI_|localStorage|sessionStorage|document\.cookie|fetch\(|XMLHttpRequest/);
  assert.doesNotMatch(skin.css, /bocchi-|@import|url\(/i);
});

test('theme names, filenames, palette and geometry are validated before assembly', async () => {
  for (const name of ['..', 'a/b', '', 'file:', 'C:\\tmp']) await assert.rejects(loadSkin(name));
  for (const mutate of [
    t => t.scene.image = '../tmp.png', t => t.scene.focus = [1, 2], t => t.scene.threadOpacity = 1,
    t => t.scene.id = 'native', t => t.scene.label = '原生', t => t.palette.ink = 'red;display:none',
    t => t.ornaments.send = 'http://untrusted', t => t.ornaments.other = 'x.svg',
    t => t.scene.minMargin = -1, t => t.alternate = 'other'
  ]) {
    const theme = structuredClone(skin.theme);
    mutate(theme);
    assert.throws(() => validateTheme(theme));
  }
  assert.throws(() => rendererSource(skin, 'invalid'));
});

test('the theme can assign only named palette values to registered color tokens', () => {
  for (const css of ['body{display:none}', '@import "evil";',
    '[data-cas-part="reader"] { margin:20px }', '[data-cas-part="reader"] { --color-text-primary:url(a) }',
    '[data-cas-part="reader"] { --color-text-primary:var(--cas-missing) }']) {
    assert.throws(() => themeRules(css));
  }
});

test('thread artwork responds to the actual column, panel and card bounds', () => {
  const area = { left: 265, top: 36, width: 1440, height: 908 };
  const scene = (right, card) => sceneGeometry(area, right, card, 'thread', skin.theme.scene);
  assert.equal(scene(1480).edge, 1215);
  assert.equal(scene(1530).artHeight, 0);
  assert.equal(scene(1200, { left: 1399, bottom: 720 }).artHeight, 0);
  assert.ok(scene(1290).artHeight > scene(1400).artHeight);
  assert.equal(scene(1200, { left: 1400, bottom: 421 }).artHeight, 571);
  assert.deepEqual(scene(1200, { left: 1705, bottom: 940 }), scene(1200));
  // 1122px pane, 768px centered column and a 300px dock just outside it.
  const docked = sceneGeometry({ left: 285, top: 36, width: 1122, height: 884 },
    1230, { left: 1408, bottom: 272 }, 'thread', skin.theme.scene);
  assert.equal(docked.cropped, false);
  assert.equal(docked.edge, 945);
  assert.ok(docked.artHeight > 340 && docked.artHeight < 350);
  assert.equal(sceneGeometry({ ...area, width: 270 }, 0, null, 'home', skin.theme.scene), null);
  assert.equal(sceneGeometry({ ...area, width: 835 }, 0, null, 'home', skin.theme.scene).cropped, true);
});

test('picker keeps clear of visible controls and yields in a crowded title bar', () => {
  const bar = { left: 200, right: 980, width: 780, top: 36, height: 46 };
  const button = { left: 900, right: 978, width: 78, top: 40, bottom: 79 };
  const slot = freeSlot(bar, [button], 110, 30);
  assert.ok(slot.left + slot.width < button.left);
  assert.equal(freeSlot(bar, [{ ...button, left: 210, width: 768 }], 34, 28), null);
});

import { lstat, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { inspectCodex } from '../adapter/codex.mjs';
import { sceneGeometry, freeSlot } from '../renderer/geometry.mjs';
import { makePicker } from '../renderer/picker.mjs';
import { installSkin } from '../renderer/install.mjs';

const themeRoot = fileURLToPath(new URL('../../themes/', import.meta.url));
const idPattern = /^[a-z][a-z0-9-]{0,39}$/;
const roles = ['picker', 'newChat', 'hero', 'sidebar', 'composer', 'perch', 'desk', 'send', 'bookmark',
  'peek', 'readingDesk', 'iconCompose', 'iconDot', 'iconSearch', 'iconFilter', 'iconFolder', 'iconFolderOpen',
  'iconBranch', 'iconSummary', 'iconLibrary', 'iconReview', 'iconPlugins', 'iconFinance',
  'iconMore', 'iconSites', 'iconSchedule', 'iconCanva', 'iconCustomize'];
const colors = ['surface', 'sidebar', 'panel', 'ink', 'muted', 'accent', 'selection'];

function check(ok, name) {
  if (!ok) throw new Error('Invalid skin field: ' + name);
}

function exact(obj, keys, name) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).every(k => keys.includes(k)) && keys.every(k => Object.hasOwn(obj, k)), name);
}

export function validateTheme(t) {
  exact(t, ['schemaVersion', 'id', 'title', 'scene', 'ornaments', 'palette'], 'theme');
  check(t.schemaVersion === 1 && typeof t.id === 'string' && idPattern.test(t.id), 'id');
  exact(t.scene, ['id', 'label', 'image', 'focus', 'threadOpacity', 'minMargin'], 'scene');
  const scene = t.scene;
  check(typeof scene.id === 'string' && idPattern.test(scene.id) && scene.id !== 'native', 'scene id');
  for (const [value, max] of [[t.title, 60], [scene.label, 6]]) {
    check(typeof value === 'string' && value.trim() && value.length <= max &&
      !/[\u0000-\u001f\u007f]/.test(value) && value !== '原生', 'label');
  }
  check(Array.isArray(scene.focus) && scene.focus.length === 2 &&
    scene.focus.every(n => Number.isFinite(n) && n >= 0 && n <= 1), 'focus');
  check(Number.isFinite(scene.threadOpacity) && scene.threadOpacity >= 0 && scene.threadOpacity <= 0.6, 'threadOpacity');
  check(Number.isInteger(scene.minMargin) && scene.minMargin >= 144 && scene.minMargin <= 640, 'minMargin');
  check(typeof scene.image === 'string' && /^[a-z0-9-]+\.png$/.test(scene.image), 'scene image');
  check(t.ornaments && Object.hasOwn(t.ornaments, 'picker'), 'picker');
  for (const [role, filename] of Object.entries(t.ornaments)) {
    check(roles.includes(role) && typeof filename === 'string' && /^[a-z0-9-]+\.svg$/.test(filename), role);
  }
  exact(t.palette, colors, 'palette');
  for (const color of Object.values(t.palette)) check(/^#[0-9a-f]{6}$/i.test(color), 'color');
}

// Theme authors can map registered Codex color tokens to palette values, never supply code.
export function themeRules(raw) {
  const text = raw.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const selector = /\[data-cas-part="(?:surface|sidebar|header|composer|reader)"\]\s*\{([^{}]+)\}/g;
  check(!text.replace(selector, '').trim(), 'theme.css selector');
  for (const match of text.matchAll(selector)) {
    for (const declaration of match[1].split(';').map(v => v.trim()).filter(Boolean)) {
      const token = /^--color-(?:text-primary|text-secondary|background-surface):\s*var\(--cas-([a-z]+)\)$/.exec(declaration);
      check(token && colors.includes(token[1]), 'theme.css value');
    }
  }
  return text;
}

async function readLocal(dir, file, limit) {
  const path = join(dir, file);
  const stat = await lstat(path);
  check(stat.isFile() && stat.size > 0 && stat.size <= limit, file);
  return readFile(path);
}

async function loadImage(dir, name) {
  const png = name.endsWith('.png');
  const bytes = await readLocal(dir, name, png ? 10 * 1024 * 1024 : 65536);
  if (png) {
    check(bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
      bytes.length > 24 && bytes.readUInt32BE(16) * bytes.readUInt32BE(20) <= 32000000, name);
  } else {
    const svg = bytes.toString('utf8').replace(/<!--[\s\S]*?-->/g, '');
    check(/^<svg\s/.test(svg) && !/<(?:script|foreignObject|style|image|use|animate|set)\b|<!|\son\w+\s*=|href\s*=|url\((?!#)/i.test(svg), name);
  }
  return { type: png ? 'image/png' : 'image/svg+xml', data: bytes.toString('base64') };
}

export async function loadSkin(id) {
  check(typeof id === 'string' && idPattern.test(id), 'theme directory');
  const dir = join(themeRoot, id);
  const assets = join(dir, 'assets');
  for (const folder of [themeRoot, dir, assets]) check((await lstat(folder)).isDirectory(), 'directory');
  const theme = JSON.parse(await readLocal(dir, 'theme.json', 16384));
  validateTheme(theme);
  check(theme.id === id, 'theme directory');
  const resources = {};
  for (const [role, name] of Object.entries({ scene: theme.scene.image, ...theme.ornaments })) {
    resources[role] = await loadImage(assets, name);
  }
  const declarations = Object.entries(theme.palette).map(([k, v]) => '--cas-' + k + ':' + v).join(';');
  const base = await readFile(new URL('../renderer/surface.css', import.meta.url), 'utf8');
  const css = '[data-cas-part]{' + declarations + '}\n' + base + '\n' +
    themeRules((await readLocal(dir, 'theme.css', 8192)).toString('utf8'));
  const adapter = JSON.parse(await readFile(new URL('../adapter/windows.json', import.meta.url)));
  return { theme, css, resources, selectors: adapter.selectors, icons: adapter.icons };
}

// Serialize exactly the same reviewed functions for the isolated browser test and Windows.
export function rendererSource(payload, session, enabled = true) {
  if (!/^[a-f0-9]{32}$/.test(session)) throw new Error('Invalid session');
  const functions = { inspectCodex, sceneGeometry, freeSlot, makePicker };
  const deps = Object.entries(functions).map(([k, fn]) => k + ':' + fn.toString()).join(',\n');
  return '(' + installSkin.toString() + ')(' + JSON.stringify(payload) + ',' +
    JSON.stringify(session) + ',{' + deps + '},' + Boolean(enabled) + ')';
}

import { readFile, readdir } from 'node:fs/promises';
import { loadSkin, rendererSource } from '../src/runtime/theme.mjs';
import { Script } from 'node:vm';

const entries = await readdir(new URL('../themes/', import.meta.url), { withFileTypes: true });
for (const entry of entries.filter(e => e.isDirectory())) {
  const skin = await loadSkin(entry.name);
  const source = rendererSource(skin, '0'.repeat(32));
  new Script(source); // syntax check only
  const code = (await readFile(new URL('../themes/' + entry.name + '/codex-theme.txt', import.meta.url), 'utf8')).trim();
  if (!code.startsWith('codex-theme-v1:') || code.includes('\n')) throw new Error('Invalid native theme');
  const { theme, variant } = JSON.parse(code.slice('codex-theme-v1:'.length));
  if (variant !== 'dark' || ['surface', 'ink', 'accent'].some(k => theme[k] !== skin.theme.palette[k])) {
    throw new Error('Color palette differs from the native code');
  }
  console.log(entry.name + ': valid, ' + Object.keys(skin.resources).length + ' images');
}

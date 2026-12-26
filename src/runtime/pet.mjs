import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { connect, localJson, validateEndpoint } from './session.mjs';

const route = 'app://-/index.html?initialRoute=%2Favatar-overlay';

// A user-supplied, verified PNG. No account data or signed URLs on disk.
export async function loadPet(base) {
  if (!base) return null;
  const dir = join(base, 'CodexAnimeSkin', 'pet-cache');
  try {
    if (!(await lstat(dir)).isDirectory()) return null;
    const path = join(dir, 'sprite.png');
    const manifest = join(dir, 'sprite.json');
    const file = await lstat(path), meta = await lstat(manifest);
    if (!file.isFile() || !meta.isFile() || file.size > 20 * 1024 ** 2 || meta.size > 512) return null;
    const { key, sha256 } = JSON.parse(await readFile(manifest, 'utf8'));
    const bytes = await readFile(path);
    if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key) ||
        createHash('sha256').update(bytes).digest('hex') !== sha256 ||
        bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        bytes.readUInt32BE(16) !== 1536 || bytes.readUInt32BE(20) !== 2288 ||
        bytes.subarray(-12).toString('hex') !== '0000000049454e44ae426082') return null;
    return { key, data: bytes.toString('base64') };
  } catch { return null; }
}

// Runs only in the overlay's isolated world. Leave inline styles, animation,
// pointer events and native URL refreshes entirely under the client's control.
export async function installPet(route, owner, cache, leased) {
  if (window !== top || location.href !== route || !document.head || !document.body) return false;
  const image = new Image();
  const binary = atob(cache.data);
  if (!binary.endsWith('\x00\x00\x00\x00IEND\xae\x42\x60\x82')) return false;
  const url = URL.createObjectURL(new Blob([Uint8Array.from(binary, c => c.charCodeAt(0))], { type: 'image/png' }));
  image.src = url;
  try {
    await image.decode();
    if (image.naturalWidth !== 1536 || image.naturalHeight !== 2288 || location.href !== route) throw Error();
  } catch { URL.revokeObjectURL(url); return false; }
  globalThis.__casPet?.remove();
  const style = document.createElement('style');
  style.textContent = '[data-cas-pet="' + owner + '"]{background-image:url("' + url + '")!important}';
  document.head.append(style);
  let current, previous, generation = 0, timer;
  const refresh = async () => {
    if (location.href !== route) return remove();
    const node = document.querySelector('[data-codex-pet-id]');
    const id = node?.dataset.codexPetId;
    const raw = node?.style.backgroundImage;
    const version = id + '\n' + raw + '\n' + node?.style.backgroundSize;
    if (current === node && previous === version) return;
    const turn = ++generation;
    if (current?.dataset.casPet === owner) delete current.dataset.casPet;
    current = node;
    previous = version;
    if (!/^pet_[a-f0-9]{32}$/.test(id) || node.style.backgroundSize !== '800% 1100%') return;
    const match = /^url\("(https:\/\/[^"]+)"\)$/.exec(raw);
    if (!match) return;
    const remote = new URL(match[1]);
    if (!remote.hostname.endsWith('.oaiusercontent.com')) return;
    const bytes = new TextEncoder().encode(id + '\n' + remote.origin + remote.pathname);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const key = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
    if (generation === turn && key === cache.key && node.isConnected) node.dataset.casPet = owner;
  };
  const observer = new MutationObserver(() => refresh().catch(remove));
  function remove() {
    generation++;
    observer.disconnect();
    clearTimeout(timer);
    if (current?.dataset.casPet === owner) delete current.dataset.casPet;
    style.remove();
    URL.revokeObjectURL(url);
    if (globalThis.__casPet?.owner === owner) delete globalThis.__casPet;
  }
  function pulse() {
    clearTimeout(timer);
    if (leased) timer = setTimeout(remove, 20000);
    return true;
  }
  globalThis.__casPet = { owner, remove, pulse };
  observer.observe(document.body, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['style', 'data-codex-pet-id'] });
  await refresh().catch(remove);
  return globalThis.__casPet?.owner === owner && pulse();
}

export function petPage(list, port) {
  const pages = list.filter(p => p.type === 'page' && p.url === route);
  if (pages.length !== 1 || !pages[0].id) return null;
  return validateEndpoint(pages[0].webSocketDebuggerUrl, port, 'page', pages[0].id);
}

export async function attachPet(endpoint, owner, cache, leased = true) {
  if (!/^[a-f0-9]{32}$/.test(owner)) throw Error('Invalid owner');
  const client = connect(endpoint);
  try {
    const frame = (await client.call('Page.getFrameTree')).frameTree.frame;
    if (frame.url !== route) throw Error('Changed pet window');
    const { executionContextId: contextId } = await client.call('Page.createIsolatedWorld', {
      frameId: frame.id, worldName: 'CodexAnimeSkinPet-' + owner
    });
    if (!Number.isSafeInteger(contextId)) throw Error('Invalid pet context');
    const run = async expression => {
      const result = await client.call('Runtime.evaluate', { expression, contextId, awaitPromise: true, returnByValue: true });
      return !result.exceptionDetails && result.result.value === true;
    };
    if (!await run('(' + installPet.toString() + ')(...' + JSON.stringify([route, owner, cache, leased]) + ')'))
      throw Error('Pet cache unavailable');
    return {
      pulse: () => run('globalThis.__casPet?.pulse()'),
      async close() {
        if (leased) await run('globalThis.__casPet?.remove()').catch(() => {});
        client.close();
      }
    };
  } catch (error) { client.close(); throw error; }
}

export async function watchPet(port, browser, owner, signal) {
  const cache = await loadPet(process.env.LOCALAPPDATA);
  if (!cache) return;
  const sameBrowser = async () => (await localJson(port, '/json/version')).webSocketDebuggerUrl === browser;
  let active;
  try {
    while (!signal.aborted) {
      try {
        if (active) {
          if (!await active.pulse()) throw Error('Pet window changed');
        } else {
          if (!await sameBrowser()) break;
          const endpoint = petPage(await localJson(port, '/json/list'), port);
          if (endpoint && await sameBrowser() && !signal.aborted) active = await attachPet(endpoint, owner, cache);
        }
      } catch {
        await active?.close();
        active = null;
      }
      await sleep(3000, undefined, { signal });
    }
  } finally { await active?.close(); }
}

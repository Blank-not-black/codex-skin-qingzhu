// Based on Bocchi v2.21.0's strict main-page and endpoint checks.
// Only the foreground launcher's new, verified loopback session is supported.
import { get } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

export function mainPage(value) {
  if (value === 'app://-/index.html') return true;
  if (typeof value !== 'string' || value.length > 512 ||
      !value.startsWith('app://-/index.html?initialRoute=') || value.includes('#')) return false;
  const u = new URL(value);
  return u.searchParams.size === 1 &&
    /^\/local\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(u.searchParams.get('initialRoute'));
}

export function validateEndpoint(value, port, kind, id) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 ||
      !['page', 'browser'].includes(kind) || typeof value !== 'string') throw new Error('Invalid endpoint');
  const prefix = 'ws://127.0.0.1:' + port + '/devtools/' + kind + '/';
  const suffix = value.slice(prefix.length);
  if (!value.startsWith(prefix) || !/^[a-z0-9._-]{8,128}$/i.test(suffix) ||
      (id !== undefined && suffix !== id)) throw new Error('Unverified endpoint');
  return value;
}

export function selectPage(list, port) {
  if (!Array.isArray(list)) throw new Error('Invalid page list');
  const pages = list.filter(p => p?.type === 'page' && mainPage(p.url));
  if (pages.length > 1) throw new Error('Multiple app windows detected. Test one window at a time.');
  if (!pages.length) return null;
  const page = pages[0];
  if (typeof page.id !== 'string') throw new Error('Missing target ID');
  return { url: page.url, endpoint: validateEndpoint(page.webSocketDebuggerUrl, port, 'page', page.id) };
}

export function localJson(port, path) {
  return new Promise((resolve, reject) => {
    const req = get({ hostname: '127.0.0.1', port, path, agent: false }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('Unexpected discovery response'));
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', part => {
        body += part;
        if (body.length > 1048576) req.destroy(new Error('Oversized discovery response'));
      });
      res.on('error', reject);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch { reject(new Error('Invalid discovery response')); }
      });
    });
    req.setTimeout(3500, () => req.destroy(new Error('Discovery timeout')));
    req.on('error', reject);
  });
}

export async function discoverPage(port, signal, read = localJson, pause = sleep, expectedBrowser) {
  const identity = async () => validateEndpoint((await read(port, '/json/version')).webSocketDebuggerUrl,
    port, 'browser');
  signal.throwIfAborted();
  const browser = await identity();
  if (expectedBrowser && browser !== expectedBrowser) throw new Error('Application restarted');
  let previous;
  for (let n = 0; n < 60; n++) {
    signal.throwIfAborted();
    const list = await read(port, '/json/list');
    // Session restore may briefly expose both a splash window and the main page.
    // Do not pick either while ambiguous, or cross a browser restart.
    const multiple = Array.isArray(list) && list.filter(p => p?.type === 'page' && mainPage(p.url)).length > 1;
    const page = multiple ? null : selectPage(list, port);
    if (browser !== await identity()) throw new Error('Application restarted');
    if (page && page.endpoint === previous?.endpoint && page.url === previous.url) return page;
    previous = page;
    await pause(500, undefined, { signal });
  }
  throw new Error('No supported main window');
}

export function connect(endpoint) {
  const socket = new WebSocket(endpoint);
  const pending = new Map();
  let sequence = 0;
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { socket.close(); reject(new Error('Connection timed out')); }, 5000);
    socket.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Connection failed')); });
  });
  socket.addEventListener('close', () => {
    for (const reject of pending.values()) reject(new Error('Window closed'));
    pending.clear();
  });
  return {
    async call(method, params = {}) {
      await ready;
      if (socket.readyState !== WebSocket.OPEN) throw new Error('Application disconnected');
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        function finish(error, value) {
          clearTimeout(timer);
          socket.removeEventListener('message', receive);
          pending.delete(id);
          if (error) reject(error);
          else resolve(value);
        }
        function receive(event) {
          let data;
          try { data = JSON.parse(event.data); } catch { return; }
          if (data.id !== id) return;
          finish(data.error ? new Error('Desktop rejected ' + method) : null, data.result);
        }
        const timer = setTimeout(() => finish(new Error('Timed out: ' + method)), 8000);
        pending.set(id, finish);
        socket.addEventListener('message', receive);
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { socket.close(); }
  };
}

export async function runSession(page, source, session, signal, report, open = connect, pause = sleep) {
  signal.throwIfAborted();
  const client = open(page.endpoint);
  let contextId;
  const run = async expression => {
    const result = await client.call('Runtime.evaluate', { expression, contextId, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error('Theme evaluation failed');
    return result.result.value;
  };
  const owner = JSON.stringify(session);
  try {
    const frame = (await client.call('Page.getFrameTree')).frameTree.frame;
    if (!mainPage(frame.url) || frame.url !== page.url) throw new Error('Unsupported main frame');
    const world = await client.call('Page.createIsolatedWorld', {
      frameId: frame.id, worldName: 'CodexAnimeSkin-' + session
    });
    contextId = world.executionContextId;
    if (!Number.isSafeInteger(contextId)) throw new Error('No isolated context');
    const guard = 'window === window.top && location.href === ' + JSON.stringify(frame.url);
    if (await run(guard) !== true) throw new Error('Main window changed');
    for (let i = 0; i < 40; i++) {
      signal.throwIfAborted();
      const ready = await run('(' + guard + ') && !!document.head && !!document.body && ' +
        'document.readyState !== "loading" && !document.querySelector("[data-cas-picker]")');
      if (ready === true) break;
      if (i === 39) throw new Error('Main window not ready');
      await pause(250, undefined, { signal });
    }
    signal.throwIfAborted();
    let state = await run('(' + guard + ') && (' + source + ')');
    let last;
    while (!signal.aborted) {
      if (state === 'asset-error') throw new Error('Theme asset decoding failed');
      if (!['native', 'home', 'thread', 'dot', 'workspace', 'suspended'].includes(state)) throw new Error('Theme stopped');
      if (state !== last) report(state);
      last = state;
      await pause(3000, undefined, { signal });
      state = await run('globalThis.__codexAnimeSkinV1?.pulse(' + owner + ')');
      if (state == null || state === 'expired') throw new Error('Theme heartbeat lost');
    }
  } finally {
    if (contextId) {
      await run('globalThis.__codexAnimeSkinV1?.remove(' + owner + ')').catch(() => {});
    }
    client.close();
  }
}

// Recover only after a successful installation, within the original verified
// browser. Never follow a different browser listening on a recycled port.
const recoverable = new Map([
  ['Theme heartbeat lost', 'lease'],
  ['Timed out: Runtime.evaluate', 'timeout'],
  ['Timed out: Page.getFrameTree', 'timeout'],
  ['Timed out: Page.createIsolatedWorld', 'timeout'],
  ['Desktop rejected Runtime.evaluate', 'context'],
  ['Desktop rejected Page.createIsolatedWorld', 'context'],
  ['Application disconnected', 'disconnect'],
  ['Window closed', 'disconnect'],
  ['Connection failed', 'disconnect'],
  ['Connection timed out', 'timeout'],
  ['Discovery timeout', 'timeout'],
  ['Main window not ready', 'pending']
]);

export async function maintainSession(port, browser, makeSource, session, signal, report, onRetry,
  { read = localJson, pause = sleep, open = connect, now = Date.now } = {}) {
  let last;
  const failures = [];
  while (!signal.aborted) {
    try {
      const page = await discoverPage(port, signal, read, pause, browser);
      await runSession(page, makeSource(last !== 'native'), session, signal, state => {
        last = state;
        report(state);
      }, open, pause);
      return;
    } catch (error) {
      if (signal.aborted) return;
      if (last && error.code === 'ECONNREFUSED') return; // Client exited.
      const reason = error.code === 'ECONNRESET' ? 'disconnect' : recoverable.get(error.message);
      if (!last || !reason) throw error;
      // Count even a successful re-mount until it has stayed up for a while.
      const time = now();
      while (failures.length && time - failures[0] >= 60000) failures.shift();
      if (failures.length >= 3) throw error;
      failures.push(time);
      onRetry(reason, failures.length);
      await pause(500 * 2 ** (failures.length - 1), undefined, { signal });
    }
  }
}

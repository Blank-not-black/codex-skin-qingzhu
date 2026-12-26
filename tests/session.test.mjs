import test from 'node:test';
import assert from 'node:assert/strict';
import { mainPage, validateEndpoint, selectPage, runSession, discoverPage, maintainSession } from '../src/runtime/session.mjs';

const url = 'app://-/index.html';
const id = '0'.repeat(32);
const port = 39120;
const endpoint = 'ws://127.0.0.1:' + port + '/devtools/page/' + id;
const page = { type: 'page', id, url, webSocketDebuggerUrl: endpoint };

test('restore waits for the same unambiguous target twice and rejects a restarted client', async () => {
  const browser = endpoint.replace('/page/', '/browser/');
  const identity = { webSocketDebuggerUrl: browser };
  const lists = [[], [page, page], [page], [], [page], [page]];
  const read = async (_, path) => path === '/json/list' ? lists.shift() : identity;
  const signal = new AbortController().signal;
  assert.deepEqual(await discoverPage(port, signal, read, async () => {}), { url, endpoint });
  assert.equal(lists.length, 0);
  let checked = false;
  await assert.rejects(discoverPage(port, signal, async (_, path) => {
    if (path === '/json/list') { checked = true; return [page]; }
    return checked ? { webSocketDebuggerUrl: browser + 'a' } : identity;
  }), /restarted/);
});

test('only the official main page and a known local route are eligible', () => {
  assert.ok(mainPage(url));
  const route = url + '?initialRoute=%2Flocal%2F12345678-1234-1234-abcd-123456789abc';
  assert.ok(mainPage(route));
  for (const name of [url + '#foo', route + '&other=1', 'https://example.org/', 'app://-/preview.html',
    url + '?initialRoute=other', 'app://-/a/../index.html']) assert.equal(mainPage(name), false);
  assert.deepEqual(selectPage([{ ...page, type: 'iframe' }, page], port), { url, endpoint });
  assert.equal(selectPage([{ ...page, url: 'about:blank' }], port), null);
  assert.throws(() => selectPage([page, page], port));
  assert.throws(() => selectPage([{ ...page, id: 'x' }], port));
});

test('reject unexpected hosts, ports, credentials, protocols, query parameters and target classes', () => {
  for (const address of [endpoint.replace('127.0.0.1', 'example.org'), endpoint.replace('39120', '39121'),
    endpoint.replace('ws:', 'http:'), endpoint.replace('127.', 'a@127.'), endpoint + '?x=1',
    endpoint.replace('/page/', '/browser/'), endpoint.replace(id, '../other')]) {
    assert.throws(() => validateEndpoint(address, port, 'page', id));
  }
});

function mockClient(frameUrl, response) {
  const calls = [];
  let closed = false;
  return {
    calls,
    get closed() { return closed; },
    close() { closed = true; },
    async call(method, params) {
      calls.push([method, params]);
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame', url: frameUrl } } };
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 };
      assert.equal(method, 'Runtime.evaluate');
      assert.equal(params.contextId, 7);
      return { result: { value: params.expression.includes('test-source') ? response : true } };
    }
  };
}

test('changed frame rejected before installation', async () => {
  const client = mockClient('app://-/other.html');
  await assert.rejects(runSession(page, 'test-source', id, new AbortController().signal, () => {}, () => client));
  assert.equal(client.calls.length, 1);
  assert.ok(client.closed);
});

test('foreground interruption cleans up only the matching isolated world', async () => {
  const client = mockClient(url, 'home');
  const abort = new AbortController();
  const statuses = [];
  await assert.rejects(runSession(page, 'test-source', id, abort.signal, state => {
    statuses.push(state);
    abort.abort();
  }, () => client), { name: 'AbortError' });
  assert.deepEqual(statuses, ['home']);
  assert.ok(client.calls.at(-1)[1].expression.includes('.remove("' + id + '")'));
  assert.ok(client.closed);
});

function interrupted(pulses, state = 'thread') {
  const abort = new AbortController();
  const browser = endpoint.replace('/page/', '/browser/');
  const clients = [], attempts = [], installed = [], sources = [];
  let current = browser;
  let pages = [page];
  let clock = 0;
  const deps = {
    now: () => clock,
    read: async (_, path) => {
      if (!current) throw Object.assign(new Error('Exited'), { code: 'ECONNREFUSED' });
      return path === '/json/list' ? pages : { webSocketDebuggerUrl: current };
    },
    pause: async ms => { clock += ms; },
    open() {
      const client = mockClient(url, state);
      clients.push(client);
      const call = client.call;
      client.call = async (method, params) => {
        if (params?.expression?.includes('.pulse(')) {
          if (!pulses.length) { abort.abort(); return { result: { value: state } }; }
          const pulse = pulses.shift();
          if (pulse instanceof Error) throw pulse;
          return { result: { value: pulse } };
        }
        return call(method, params);
      };
      return client;
    }
  };
  return {
    clients, attempts, installed, sources, abort,
    restart() { current += 'b'; },
    exit() { current = null; },
    duplicate() { pages = [page, page]; },
    advance() { clock += 61000; },
    run(onRetry = () => {}) {
      return maintainSession(port, browser, enabled => {
        sources.push(enabled);
        return 'test-source';
      }, id, abort.signal, status => installed.push(status), (reason, count) => {
        attempts.push([reason, count]);
        onRetry();
      }, deps);
    }
  };
}

test('a stalled renderer, expired lease or reload recovers once and closes both connections', async () => {
  for (const [pulse, reason] of [
    [undefined, 'lease'], ['expired', 'lease'], [new Error('Window closed'), 'disconnect'],
    [new Error('Timed out: Runtime.evaluate'), 'timeout'],
    [new Error('Desktop rejected Runtime.evaluate'), 'context']
  ]) {
    const t = interrupted([pulse], 'dot');
    await t.run();
    assert.deepEqual(t.installed, ['dot', 'dot']);
    assert.deepEqual(t.attempts, [[reason, 1]]);
    assert.ok(t.clients.every(c => c.closed && c.calls.at(-1)[1].expression.includes('.remove(')));
  }
});

test('workspace pages keep the existing session alive', async () => {
  const t = interrupted([], 'workspace');
  await t.run();
  assert.deepEqual(t.installed, ['workspace']);
  assert.deepEqual(t.attempts, []);
});

test('native choice survives recovery, repeated failures are bounded and quiet time resets the limit', async () => {
  const t = interrupted([undefined, undefined, undefined, undefined], 'native');
  await assert.rejects(t.run(), /heartbeat lost/);
  assert.deepEqual(t.sources, [true, false, false, false]);
  assert.deepEqual(t.attempts.map(a => a[1]), [1, 2, 3]);
  const stable = interrupted(['expired', 'expired', 'expired', 'expired']);
  await stable.run(stable.advance);
  assert.deepEqual(stable.attempts.map(a => a[1]), [1, 1, 1, 1]);
});

test('do not remount on browser replacement, ambiguous windows, shutdown or invalid state', async () => {
  const restarted = interrupted(['expired']);
  await assert.rejects(restarted.run(restarted.restart), /restarted/);
  const multiple = interrupted(['expired']);
  await assert.rejects(multiple.run(multiple.duplicate), /No supported main window/);
  const stopped = interrupted(['expired']);
  await stopped.run(() => stopped.abort.abort());
  const failed = interrupted(['unavailable']);
  await assert.rejects(failed.run(), /Theme stopped/);
  const exited = interrupted([new Error('Window closed')]);
  await exited.run(exited.exit);
  for (const t of [restarted, multiple, stopped, failed, exited]) assert.equal(t.clients.length, 1);
});

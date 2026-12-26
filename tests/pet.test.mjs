import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPet, petPage } from '../src/runtime/pet.mjs';

test('only a unique overlay on the verified local endpoint qualifies', () => {
  const id = 'a'.repeat(32);
  const url = 'app://-/index.html?initialRoute=%2Favatar-overlay';
  const endpoint = 'ws://127.0.0.1:12345/devtools/page/' + id;
  const page = { type: 'page', id, url, webSocketDebuggerUrl: endpoint };
  assert.equal(petPage([page], 12345), endpoint);
  assert.equal(petPage([page, page], 12345), null);
  for (const changes of [{ type: 'iframe' }, { url: url + '#x' }, { url: 'app://-/index.html' }, { id: null }])
    assert.equal(petPage([{ ...page, ...changes }], 12345), null);
  assert.throws(() => petPage([page], 12344));
  assert.throws(() => petPage([{ ...page, id: 'b'.repeat(32) }], 12345));
});

test('missing cache leaves the overlay alone', async () => {
  assert.equal(await loadPet(undefined), null);
  assert.equal(await loadPet('tests/fixtures'), null);
});

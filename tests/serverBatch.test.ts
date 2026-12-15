import test from 'node:test';
import assert from 'node:assert/strict';

const saved = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) };
const { serverIsOn, serverReady, setSwitcher, trackSwitch } = await import('../src/api/serverBatch.ts');

test('a read takes the server back after another tab moved it, and only then', async () => {
  const asked: string[] = [];
  const go = (id: string) => trackSwitch(id, async () => { asked.push(id); });
  setSwitcher(go);
  await go('mine');
  await serverReady();
  assert.deepEqual(asked, ['mine']);
  saved.set('ips_server_batch', 'other');   // another tab opened its own workspace
  assert.equal(serverIsOn('mine'), false);
  await serverReady();
  assert.deepEqual(asked, ['mine', 'mine']);
  assert.equal(serverIsOn('mine'), true);
});

test('a failed switch stops the read instead of returning another workspace', async () => {
  await trackSwitch('mine', async () => {});
  setSwitcher(id => trackSwitch(id, async () => { throw new Error('offline'); }));
  saved.set('ips_server_batch', 'other');
  await assert.rejects(serverReady(), /offline/);
});

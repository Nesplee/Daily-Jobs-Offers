const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchAll } = require('../../n8n/logic/fetch_with_retry.js');

test('retries only the failed requests, after each delay, and keeps the order', async () => {
  const calls = [];
  const sleeps = [];
  const send = async (r) => {
    calls.push(r);
    if (r === 'b' && calls.filter((c) => c === 'b').length === 1) throw Object.assign(new Error('x'), { response: { status: 429 } });
    if (r === 'c') throw new Error('Request failed with status code 503 https://api.example/?app_key=secret');
    return r.toUpperCase();
  };
  const out = await fetchAll(['a', 'b', 'c'], send, async (ms) => sleeps.push(ms), { intervalMs: 1, retryDelaysMs: [10, 20] });
  assert.deepEqual(calls, ['a', 'b', 'c', 'b', 'c', 'c']);
  assert.deepEqual(sleeps, [1, 1, 10, 1, 20]);
  assert.deepEqual(out, [{ body: 'A' }, { body: 'B' }, { error: { message: 'Request failed with status code 503' } }]);
});

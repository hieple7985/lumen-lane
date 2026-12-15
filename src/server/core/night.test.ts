import assert from 'node:assert/strict';
import test from 'node:test';
import { shiftUtcDate } from '../../shared/dates.ts';
import { keys } from './keys.ts';
import { MemoryStore } from './memoryStore.ts';
import { nightFor } from './night.ts';
import { NIGHT } from './testKit.ts';

test('a night is pinned in storage and an unreadable record is regenerated', async () => {
  const store = new MemoryStore();
  const first = await nightFor(store, NIGHT);
  const key = keys.night(NIGHT);
  assert.equal(await store.get(key), JSON.stringify(first));
  await store.set(key, '{"board":{"size":3},"par":2,"district":"harbor"}');
  assert.deepEqual(await nightFor(store, NIGHT), first);
  await store.set(
    key,
    '{"board":{"size":5,"emitter":0,"dir":1,"cells":"oooooooooooooooooooooooo"},"par":2,"district":"harbor"}'
  );
  assert.deepEqual(
    await nightFor(store, NIGHT),
    first,
    'a board from an older engine is replaced'
  );
});

test('a night is set in the district that won the vote the day before', async () => {
  const store = new MemoryStore();
  await store.hSet(keys.votes(shiftUtcDate(NIGHT, -1)), {
    observatory: '3',
    harbor: '2',
  });
  assert.equal((await nightFor(store, NIGHT)).district, 'observatory');

  // With no votes at all the district still depends only on the date.
  const first = await nightFor(new MemoryStore(), '2026-12-25');
  const again = await nightFor(new MemoryStore(), '2026-12-25');
  assert.equal(first.district, again.district);
  assert.deepEqual(first.board, again.board);
});

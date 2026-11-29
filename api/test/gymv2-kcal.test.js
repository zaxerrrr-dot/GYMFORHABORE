/* Habcore Gym kl25: calories on a Community card only when the person switched them on (SHOW_DEFAULT.kcal
   false), measured before the estimate saved at Finish. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factsOf, SHOW_DEFAULT, SHOW_KEYS } from '../gymv2/social.js';

const W = extra => ({ id: 'w', start: 0, end: 3600e3, entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true }] }], ...extra });
test('kcal on the card: off by default, measured first, the estimate marked', () => {
  assert.equal(SHOW_DEFAULT.kcal, false);
  assert.ok(SHOW_KEYS.includes('kcal'));
  assert.equal(factsOf(W({ kcal: 400 }), SHOW_DEFAULT).kcal, undefined);
  assert.deepEqual([factsOf(W({ kcal: 400, kcalEst: 300 }), { kcal: true }).kcal, factsOf(W({ kcal: 400 }), { kcal: true }).kcalEst], [400, undefined]);
  const e = factsOf(W({ kcalEst: 300 }), { kcal: true });
  assert.deepEqual([e.kcal, e.kcalEst], [300, true]);
  assert.equal(factsOf(W({ kcalEst: 99999 }), { kcal: true }).kcal, undefined);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { acceptProgram, earned, enabledFor, lastVisit, rewardLabel, rewardProblem } = require('../src/services/loyalty-rules');

const free = (visits, serviceIds = []) => ({ visits, type: 'free', serviceIds });
const base = { isActive: true, delivery: 'auto', rewards: [free(4)], stampDays: null, rewardDays: 60 };
const ok = (change) => acceptProgram({ ...base, ...change }).ok;

test('acepta uno o dos premios en orden y rechaza lo que no se puede cumplir', () => {
  assert.equal(ok({}), true);
  assert.equal(ok({ rewards: [{ visits: 3, type: 'percent', percent: 20 }, free(6)] }), true);
  assert.equal(acceptProgram(base).program.rewards[0].percent, 100);
  for (const rewards of [[], [free(1)], [free(6), free(4)], [free(4), free(4)], [free(2), free(4), free(6)], [free(2.5)], [null], [free(3), free(16)],
    [{ visits: 4, type: 'percent', percent: 100 }], [{ visits: 4, type: 'percent' }], [{ visits: 4, type: 'regalo' }], [free(4, [7])]]) {
    assert.equal(ok({ rewards }), false, JSON.stringify(rewards));
  }
  assert.equal(ok({ stampDays: 10 }), false);
  assert.equal(ok({ stampDays: 90 }), true);
  assert.equal(ok({ rewardDays: 1 }), false);
  assert.equal(ok({ delivery: 'otra' }), false);
  assert.equal(ok({ isActive: 'si' }), false);
});

test('cada premio se gana al llegar a su visita', () => {
  const rules = [{ ...free(3) }, { ...free(6) }];
  assert.equal(earned(rules, 2).length, 0);
  assert.equal(earned(rules, 3).length, 1);
  assert.equal(earned(rules, 6).length, 2);
  assert.equal(lastVisit(rules), 6);
  assert.equal(rewardLabel({ type: 'percent', percent: 20 }), '20 % menos');
});

test('el premio respeta su vencimiento, su servicio y un solo uso', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const reward = { status: 'AVAILABLE', expiresAt: new Date('2027-01-20T00:00:00Z'), serviceIds: ['corte'] };
  const booking = { serviceId: 'corte', day: new Date('2027-01-05T00:00:00Z'), now };
  assert.equal(rewardProblem(reward, booking), null);
  assert.match(rewardProblem(reward, { ...booking, serviceId: 'barba' }), /servicio/);
  assert.match(rewardProblem(reward, { ...booking, serviceId: null }), /servicio/);
  assert.match(rewardProblem(reward, { ...booking, day: new Date('2027-02-01T00:00:00Z') }), /antes de que venza/);
  assert.match(rewardProblem({ ...reward, status: 'RESERVED' }, booking), /en uso/);
  assert.match(rewardProblem({ ...reward, expiresAt: now }, booking), /venci/);
});

test('sin lista la tarjeta queda apagada para todos', () => {
  assert.equal(enabledFor([], 'gabriel'), false);
  assert.equal(enabledFor(['gabriel'], 'gabriel'), true);
  assert.equal(enabledFor(['gabriel'], 'otro'), false);
  assert.equal(enabledFor(['*'], 'otro'), true);
});

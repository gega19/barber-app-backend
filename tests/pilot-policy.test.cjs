const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  decision,
  initialPolicy,
  policySchema,
} = require('../src/services/pilot-policy');

test('Reservas y pagos son independientes, exclusión y pausa tienen prioridad', () => {
  const p = initialPolicy();
  const id = '9edfbd6a-2a54-4fce-91b0-20a050f9a628';
  p.groups.push({ id, name: 'Piloto', members: ['ambas', 'excluido'] });
  p.rules.bookings.include = ['reservas'];
  p.rules.payments.include = ['pagos'];
  for (const feature of ['bookings', 'payments']) {
    p.rules[feature].includeGroups.push(id);
    p.rules[feature].exclude.push('excluido');
  }
  for (const [account, bookings, payments] of [
    ['reservas', true, false],
    ['pagos', false, true],
    ['ambas', true, true],
    ['excluido', false, false],
  ]) {
    assert.equal(decision(p, 'bookings', account).allowed, bookings);
    assert.equal(decision(p, 'payments', account).allowed, payments);
  }
  p.rules.bookings.all = true;
  p.rules.bookings.excludeGroups.push(id);
  assert.equal(decision(p, 'bookings', 'ambas').allowed, false);
  assert.equal(decision(p, 'bookings', 'nuevo').allowed, true);
  p.rules.bookings.paused = true;
  assert.equal(decision(p, 'bookings', 'nuevo').allowed, false);
  assert.equal(decision(p, 'payments', 'ambas').allowed, true);
  p.groups = [];
  assert.equal(policySchema.safeParse(p).success, false);
});

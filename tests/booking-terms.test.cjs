const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  acceptCollection,
  amountDue,
  balanceAfter,
  holdIsDue,
  quoteCollection,
} = require('../src/services/booking-terms');

test('un servicio de 20 deja 6 de anticipo, 20 de pago total o nada por adelantado', () => {
  const deposit = quoteCollection(20, 'deposit', 30);
  assert.equal(deposit.required, 6);
  assert.equal(deposit.balance, 14);
  assert.equal(deposit.holds, true);
  const full = quoteCollection(20, 'full', null);
  assert.equal(full.required, 20);
  assert.equal(full.balance, 0);
  const none = quoteCollection(20, 'none', null);
  assert.equal(none.required, 0);
  assert.equal(none.holds, false);
  assert.equal(quoteCollection(20, 'deposit', null).ok, false);
  assert.equal(quoteCollection(0.01, 'deposit', 1).ok, false);
  assert.equal(quoteCollection(0, 'full', null).ok, false);
  assert.equal(acceptCollection({ mode: 'deposit', percent: 30, holdMinutes: 15 }).ok, true);
  assert.equal(acceptCollection({ mode: 'deposit', percent: 0, holdMinutes: 15 }).ok, false);
  assert.equal(acceptCollection({ mode: 'deposit', percent: true, holdMinutes: 15 }).ok, false);
  assert.equal(acceptCollection({ mode: 'full', percent: null, holdMinutes: 4 }).ok, false);
});

test('el anticipo confirma y deja el saldo; el cupo vence solo si sigue pendiente', () => {
  const due = amountDue({
    paymentStatus: 'PENDING',
    requiredAmount: 6,
    balanceDue: 20,
    agreedPrice: 20,
    servicePrice: 20,
  });
  assert.equal(due, 6);
  assert.deepEqual(balanceAfter(20, 6), { balance: 14, paymentStatus: 'PARTIAL' });
  assert.deepEqual(balanceAfter(14, 14), { balance: 0, paymentStatus: 'VERIFIED' });
  const now = new Date('2026-12-05T18:00:00.000Z');
  assert.equal(holdIsDue({
    holdUntil: new Date('2026-12-05T17:00:00.000Z'),
    status: 'PENDING',
    paymentStatus: 'PENDING',
  }, now), true);
  assert.equal(holdIsDue({
    holdUntil: new Date('2026-12-05T17:00:00.000Z'),
    status: 'CONFIRMED',
    paymentStatus: 'PARTIAL',
  }, now), false);
});

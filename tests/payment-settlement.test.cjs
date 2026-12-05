const { test } = require('node:test');
const assert = require('node:assert/strict');
const { acceptPayment, sameNotice, settleDecision, statusAfterPayment } = require('../src/services/payment-settlement');

const open = {
  found: true,
  status: 'PENDING',
  paymentStatus: 'PENDING',
  amount: 20,
  currency: 'USD',
  paymentsActive: true,
};

test('un cobro del importe acordado se aplica y el resto queda para revisión', () => {
  assert.equal(settleDecision(open, { amount: 20, currency: 'USD' }).outcome, 'applied');
  assert.equal(settleDecision(open, { amount: 20.001, currency: 'USD' }).outcome, 'applied');
  assert.equal(settleDecision({ ...open, currency: null }, { amount: 20, currency: 'USD' }).outcome, 'applied');
  assert.equal(settleDecision(open, { amount: 19, currency: 'USD' }).reason, 'El importe no coincide.');
  assert.equal(settleDecision(open, { amount: 20, currency: 'EUR' }).reason, 'La moneda no coincide.');
  assert.equal(settleDecision({ ...open, found: false }, { amount: 20, currency: 'USD' }).reason, 'No hay una cita con ese identificador.');
  assert.equal(settleDecision({ ...open, status: 'CANCELLED' }, { amount: 20, currency: 'USD' }).reason, 'La cita está cancelada.');
  assert.equal(settleDecision({ ...open, paymentsActive: false }, { amount: 20, currency: 'USD' }).reason, 'La verificación automática no está activa para este barbero.');
  assert.equal(settleDecision({ ...open, paymentStatus: 'NOT_REQUIRED' }, { amount: 20, currency: 'USD' }).reason, 'Esta cita no espera un pago.');
  assert.equal(settleDecision({ ...open, paymentStatus: 'VERIFIED' }, { amount: 20, currency: 'USD' }).reason, 'Esta cita ya tiene un pago verificado.');
  assert.equal(settleDecision({ ...open, amount: null }, { amount: 20, currency: 'USD' }).reason, 'La cita no tiene un importe acordado.');
  assert.equal(settleDecision({ ...open, paymentStatus: null }, { amount: 20, currency: 'USD' }).outcome, 'applied');
  assert.equal(settleDecision({ ...open, paymentStatus: 'REJECTED' }, { amount: 20, currency: 'USD' }).outcome, 'applied');
  assert.equal(settleDecision(open, { amount: 20.006, currency: 'USD' }).reason, 'El importe no coincide.');
  assert.equal(statusAfterPayment('PENDING', true), 'CONFIRMED');
  assert.equal(statusAfterPayment('COMPLETED', true), 'COMPLETED');
  assert.equal(statusAfterPayment('COMPLETED', false), 'COMPLETED');
  assert.equal(sameNotice({ appointmentId: 'cita-1', amount: 20, currency: 'USD' }, { appointmentId: 'cita-1', amount: 20.001, currency: 'USD' }), true);
  assert.equal(sameNotice({ appointmentId: 'cita-1', amount: 20, currency: 'USD' }, { appointmentId: 'cita-2', amount: 20, currency: 'USD' }), false);
});

test('un cobro sin referencia, cita, importe o moneda no se registra', () => {
  const valid = { reference: 'cobro-123', appointmentId: 'cita-1', amount: 20, currency: 'usd' };
  assert.equal(acceptPayment(valid).ok, true);
  assert.equal(acceptPayment(valid).currency, 'USD');
  assert.equal(acceptPayment({ ...valid, reference: 'corta' }).ok, false);
  assert.equal(acceptPayment({ ...valid, appointmentId: '' }).ok, false);
  assert.equal(acceptPayment({ ...valid, amount: 0 }).ok, false);
  assert.equal(acceptPayment({ ...valid, currency: 'US' }).ok, false);
  assert.equal(acceptPayment({ ...valid, amount: '20.50' }).amount, 20.5);
  assert.equal(acceptPayment({ ...valid, amount: true }).ok, false);
  assert.equal(acceptPayment({ ...valid, amount: '20abc' }).ok, false);
  assert.equal(acceptPayment({ ...valid, reference: 'r'.repeat(81) }).ok, false);
});

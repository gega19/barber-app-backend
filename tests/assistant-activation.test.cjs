const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  activationView,
  channelOf,
  choicesOf,
  emptyChoices,
  externalRef,
  barberIdFromRef,
  nextChoices,
} = require('../src/services/assistant-activation');
const { initialPolicy } = require('../src/services/pilot-policy');

test('pagos se activa sin WhatsApp y reservas espera el mismo canal al reconectar', () => {
  const policy = initialPolicy();
  policy.rules.payments.include = ['pagos'];
  policy.rules.bookings.include = ['reservas'];
  const none = { connectorId: null, name: null, preview: false };
  const payments = nextChoices(policy, 'pagos', emptyChoices(), 'payments', true);
  assert.equal(payments.ok, true);
  const paymentView = activationView(policy, 'pagos', payments.choices, none, '');
  assert.equal(paymentView.features.find((item) => item.key === 'payments').active, true);
  assert.equal(paymentView.channel.required, false);
  assert.equal(nextChoices(policy, 'pagos', emptyChoices(), 'bookings', true).ok, false);

  const chosen = nextChoices(policy, 'reservas', emptyChoices(), 'bookings', true);
  const pending = activationView(policy, 'reservas', chosen.choices, none, '');
  assert.equal(pending.features.find((item) => item.key === 'bookings').active, false);
  assert.equal(pending.channel.required, true);
  const connected = activationView(
    policy,
    'reservas',
    chosen.choices,
    { connectorId: 'wa-1', name: 'Local', preview: false },
    '',
  );
  assert.equal(connected.features.find((item) => item.key === 'bookings').active, true);
  assert.equal(externalRef('reservas'), 'bartop:reservas');
  const again = activationView(
    policy,
    'reservas',
    chosen.choices,
    { connectorId: 'wa-1', name: 'Local actualizado', preview: false },
    '',
  );
  assert.equal(again.channel.name, 'Local actualizado');
  assert.equal(again.features.filter((item) => item.needsChannel && item.active).length, 1);

  policy.rules.bookings.exclude = ['reservas'];
  const excluded = activationView(policy, 'reservas', chosen.choices, { connectorId: 'wa-1', name: 'Local', preview: false }, 'soporte@example.test');
  assert.equal(excluded.features.find((item) => item.key === 'bookings').active, false);
  assert.equal(barberIdFromRef('bartop:reservas'), 'reservas');
  assert.equal(barberIdFromRef('otro'), null);
  assert.deepEqual(choicesOf(null), emptyChoices());
  assert.equal(choicesOf({ bookings: true, payments: false, reminders: false, summaries: true }).bookings, true);
  assert.equal(channelOf(null).connectorId, null);
  assert.equal(channelOf({ whatsappConnectorId: 'wa-1', whatsappName: 'Local', whatsappPreview: true }).preview, true);
});

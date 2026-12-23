const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appointmentLink, awaitsDeposit, bookingEmail } = require('../src/services/booking-email');
const { priceBooking } = require('../src/services/booking-terms');
const { attendance } = require('../src/services/attendance');

const base = {
  id: 'cita1', barberName: 'Carlos', clientName: 'Ana', clientPhone: '+584120000000', serviceName: 'Corte',
  when: '9 de enero de 2027 a las 10:00', total: '$10.00', discounted: false, byWhatsApp: true,
};

test('el correo trae los datos de la cita y escapa lo que escribe el cliente', () => {
  const mail = bookingEmail({ ...base, clientName: '<b>Ana</b>\r\nBcc: x' }, 'https://app.bartop.test/appointments/cita1');
  assert.ok(mail.html.includes('&lt;b&gt;Ana&lt;/b&gt;'));
  assert.ok(!mail.html.includes('<b>Ana'));
  assert.ok(!/[\r\n]/.test(mail.subject));
  for (const value of ['Corte', '10:00', '$10.00', 'WhatsApp', '+584120000000', '/appointments/cita1']) {
    assert.ok(mail.text.includes(value), value);
  }
});

test('sin una direccion publica el correo sale sin enlace', () => {
  assert.equal(appointmentLink('http://127.0.0.1:4312', 'cita1'), null);
  assert.ok(!bookingEmail(base, null).html.includes('Ver la cita'));
});

test('una cita con anticipo espera al pago', () => {
  assert.equal(awaitsDeposit({ requiredAmount: 6, paymentStatus: 'PENDING' }), true);
  assert.equal(awaitsDeposit({ requiredAmount: 6, paymentStatus: 'PARTIAL' }), false);
  assert.equal(awaitsDeposit({ requiredAmount: 6, paymentStatus: 'VERIFIED' }), false);
  assert.equal(awaitsDeposit({ requiredAmount: null, paymentStatus: 'PENDING' }), false);
});

test('el precio guardado sigue la promocion y nunca baja de cero', () => {
  assert.deepEqual(priceBooking(15, null), { basePrice: 15, discountAmount: 0, totalPrice: 15 });
  assert.deepEqual(priceBooking(15, { discount: 20, discountAmount: null }), { basePrice: 15, discountAmount: 3, totalPrice: 12 });
  assert.deepEqual(priceBooking(15, { discount: 20, discountAmount: 5 }), { basePrice: 15, discountAmount: 5, totalPrice: 10 });
  assert.equal(priceBooking(15, { discount: null, discountAmount: 40 }).totalPrice, 0);
});

test('solo se atiende una cita vigente y de hoy o antes', () => {
  assert.deepEqual(attendance('CONFIRMED', '2026-12-23', '2026-12-23'), { ok: true, repeated: false });
  assert.deepEqual(attendance('COMPLETED', '2026-12-20', '2026-12-23'), { ok: true, repeated: true });
  assert.equal(attendance('CANCELLED', '2026-12-20', '2026-12-23').ok, false);
  assert.equal(attendance('PENDING', '2026-12-24', '2026-12-23').ok, false);
});

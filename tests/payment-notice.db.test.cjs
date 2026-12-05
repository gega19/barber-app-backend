const { test } = require('node:test');
const assert = require('node:assert/strict');

const enabled = process.env.CHAT_BOOKING_DB === '1';

test('un cobro acreditado confirma la cita y uno repetido o distinto no la cambia otra vez', { skip: enabled ? false : 'define CHAT_BOOKING_DB=1 para usar la base local' }, async () => {
  const db = require('../src/config/prisma').default;
  const { recordPayment } = require('../src/services/payment-notice');
  const barberId = 'cmx9ga6hd00050n250nt65taw';
  const closedBarberId = 'cmx9ga6it00070n258wf0faaj';
  let appointmentId = '';
  let closedAppointmentId = '';
  const references = ['cobro-prueba-1', 'cobro-prueba-2', 'cobro-prueba-3', 'cobro-prueba-4', 'cobro-prueba-5', 'cobro-prueba-6', 'cobro-prueba-7', 'cobro-prueba-8'];
  const extraIds = [];

  try {
    const service = await db.service.findFirst({ where: { barberId } });
    assert.ok(service, 'el barbero activo no tiene un servicio');
    const appointment = await db.appointment.create({
      data: {
        barberId,
        serviceId: service.id,
        date: new Date('2027-06-16T00:00:00.000Z'),
        time: '11:00',
        status: 'PENDING',
        paymentStatus: 'PENDING',
        clientName: 'Gabriel',
        clientPhone: '+58 412 0007788',
        agreedPrice: service.price,
        agreedCurrency: 'USD',
      },
    });
    appointmentId = appointment.id;
    const applied = await recordPayment({
      reference: references[0],
      appointmentId,
      amount: service.price,
      currency: 'USD',
    });
    const stored = await db.appointment.findUnique({ where: { id: appointmentId } });
    assert.equal(applied.outcome, 'applied');
    assert.equal(applied.replayed, false);
    assert.equal(stored.status, 'CONFIRMED');
    assert.equal(stored.paymentStatus, 'VERIFIED');

    const repeated = await recordPayment({
      reference: references[0],
      appointmentId,
      amount: service.price,
      currency: 'USD',
    });
    assert.equal(repeated.replayed, true);
    assert.equal(repeated.outcome, 'applied');

    const mismatch = await recordPayment({
      reference: references[1],
      appointmentId,
      amount: service.price + 5,
      currency: 'USD',
    });
    assert.equal(mismatch.outcome, 'review');
    assert.equal(mismatch.reason, 'Esta cita ya tiene un pago verificado.');

    const closed = await db.appointment.create({
      data: {
        barberId: closedBarberId,
        date: new Date('2027-06-16T00:00:00.000Z'),
        time: '12:00',
        status: 'PENDING',
        paymentStatus: 'PENDING',
        clientName: 'Gabriel',
        clientPhone: '+58 412 0007799',
        agreedPrice: 20,
        agreedCurrency: 'USD',
      },
    });
    closedAppointmentId = closed.id;
    const blocked = await recordPayment({
      reference: references[2],
      appointmentId: closed.id,
      amount: 20,
      currency: 'USD',
    });
    const closedStored = await db.appointment.findUnique({ where: { id: closed.id } });
    assert.equal(blocked.outcome, 'review');
    assert.equal(blocked.reason, 'La verificación automática no está activa para este barbero.');
    assert.equal(closedStored.status, 'PENDING');

    const wrongAmount = await db.appointment.create({
      data: {
        barberId,
        serviceId: service.id,
        date: new Date('2027-06-17T00:00:00.000Z'),
        time: '11:00',
        status: 'PENDING',
        paymentStatus: null,
        clientName: 'Gabriel',
        clientPhone: '+58 412 0007800',
        agreedPrice: 20,
        agreedCurrency: 'USD',
      },
    });
    extraIds.push(wrongAmount.id);
    const short = await recordPayment({ reference: references[3], appointmentId: wrongAmount.id, amount: 15, currency: 'USD' });
    const shortStored = await db.appointment.findUnique({ where: { id: wrongAmount.id } });
    assert.equal(short.outcome, 'review');
    assert.equal(short.reason, 'El importe no coincide.');
    assert.equal(shortStored.paymentStatus, null);
    const paid = await recordPayment({ reference: references[4], appointmentId: wrongAmount.id, amount: '20', currency: 'usd' });
    const paidStored = await db.appointment.findUnique({ where: { id: wrongAmount.id } });
    assert.equal(paid.outcome, 'applied');
    assert.equal(paidStored.paymentStatus, 'VERIFIED');
    assert.equal(paidStored.status, 'CONFIRMED');

    await assert.rejects(
      () => recordPayment({ reference: references[4], appointmentId: closed.id, amount: 20, currency: 'USD' }),
      (error) => error.status === 409 && error.message === 'Esa referencia ya se usó para otro cobro.',
    );

    const otherCurrency = await recordPayment({ reference: references[5], appointmentId: wrongAmount.id, amount: 20, currency: 'EUR' });
    assert.equal(otherCurrency.reason, 'Esta cita ya tiene un pago verificado.');

    const missing = await recordPayment({ reference: references[6], appointmentId: 'cita-que-no-existe', amount: 20, currency: 'USD' });
    assert.equal(missing.reason, 'No hay una cita con ese identificador.');

    const attended = await db.appointment.create({
      data: {
        barberId,
        serviceId: service.id,
        date: new Date('2027-06-18T00:00:00.000Z'),
        time: '11:00',
        status: 'COMPLETED',
        paymentStatus: 'PENDING',
        clientName: 'Gabriel',
        clientPhone: '+58 412 0007801',
        agreedPrice: 20,
        agreedCurrency: 'USD',
      },
    });
    extraIds.push(attended.id);
    const attendedPayment = await recordPayment({ reference: references[7], appointmentId: attended.id, amount: 20, currency: 'USD' });
    const attendedStored = await db.appointment.findUnique({ where: { id: attended.id } });
    assert.equal(attendedPayment.outcome, 'applied');
    assert.equal(attendedStored.status, 'COMPLETED');
    assert.equal(attendedStored.paymentStatus, 'VERIFIED');
  } finally {
    await db.paymentNotice.deleteMany({ where: { reference: { in: references } } });
    const ids = [appointmentId, closedAppointmentId, ...extraIds].filter(Boolean);
    if (ids.length > 0) await db.appointment.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  }
});

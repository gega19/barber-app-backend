const { test } = require('node:test');
const assert = require('node:assert/strict');

const enabled = process.env.CHAT_BOOKING_DB === '1';

test('el anticipo queda congelado, confirma con el importe exigido y libera el cupo vencido', { skip: enabled ? false : 'define CHAT_BOOKING_DB=1 para usar la base local' }, async () => {
  const db = require('../src/config/prisma').default;
  const { createChatBooking } = require('../src/services/chat-booking');
  const { recordPayment } = require('../src/services/payment-notice');
  const { releaseExpiredHolds } = require('../src/services/hold-release');
  const { externalRef } = require('../src/services/assistant-activation');
  const barberId = 'cmx9ga6hd00050n250nt65taw';
  const ref = externalRef(barberId);
  const created = [];

  try {
    const service = await db.service.findFirst({ where: { barberId } });
    assert.ok(service);
    await db.assistantSetting.update({
      where: { barberId },
      data: { collectionMode: 'deposit', depositPercent: 30, holdMinutes: 15 },
    });
    const booking = await createChatBooking({
      externalRef: ref,
      serviceId: service.id,
      date: '2027-07-06',
      time: '15:00',
      clientName: 'Gabriel',
      clientPhone: '+58 412 0007810',
      requestId: 'anticipo-prueba-1',
    });
    created.push(booking.id);
    const required = Math.round(service.price * 30) / 100;
    assert.equal(booking.status, 'PENDING');
    assert.equal(booking.requiredAmount, required);
    assert.equal(booking.balanceDue, service.price);
    assert.ok(booking.holdUntil);

    await db.assistantSetting.update({
      where: { barberId },
      data: { depositPercent: 50 },
    });
    const replay = await createChatBooking({
      externalRef: ref,
      serviceId: service.id,
      date: '2027-07-06',
      time: '15:00',
      clientName: 'Gabriel',
      clientPhone: '+58 412 0007810',
      requestId: 'anticipo-prueba-1',
    });
    assert.equal(replay.replayed, true);
    assert.equal(replay.requiredAmount, required);

    const deposit = await recordPayment({
      reference: 'anticipo-cobro-1',
      appointmentId: booking.id,
      amount: required,
      currency: 'USD',
    });
    const afterDeposit = await db.appointment.findUnique({ where: { id: booking.id } });
    assert.equal(deposit.outcome, 'applied');
    assert.equal(afterDeposit.paymentStatus, 'PARTIAL');
    assert.equal(afterDeposit.status, 'CONFIRMED');
    assert.equal(afterDeposit.balanceDue, Math.round((service.price - required) * 100) / 100);
    assert.equal(afterDeposit.holdUntil, null);

    const balance = await recordPayment({
      reference: 'anticipo-cobro-2',
      appointmentId: booking.id,
      amount: afterDeposit.balanceDue,
      currency: 'USD',
    });
    const afterBalance = await db.appointment.findUnique({ where: { id: booking.id } });
    assert.equal(balance.outcome, 'applied');
    assert.equal(afterBalance.paymentStatus, 'VERIFIED');
    assert.equal(afterBalance.balanceDue, 0);

    const held = await db.appointment.create({
      data: {
        barberId,
        serviceId: service.id,
        date: new Date('2027-07-07T00:00:00.000Z'),
        time: '15:00',
        status: 'PENDING',
        paymentStatus: 'PENDING',
        clientName: 'Gabriel',
        clientPhone: '+58 412 0007811',
        agreedPrice: service.price,
        requiredAmount: required,
        balanceDue: service.price,
        holdUntil: new Date('2026-12-05T12:00:00.000Z'),
      },
    });
    created.push(held.id);
    assert.ok(await releaseExpiredHolds(new Date('2026-12-05T18:00:00.000Z')) >= 1);
    const released = await db.appointment.findUnique({ where: { id: held.id } });
    assert.equal(released.status, 'CANCELLED');
    assert.equal(afterBalance.status, 'CONFIRMED');
  } finally {
    await db.paymentNotice.deleteMany({ where: { reference: { in: ['anticipo-cobro-1', 'anticipo-cobro-2'] } } });
    if (created.length > 0) await db.appointment.deleteMany({ where: { id: { in: created } } });
    await db.assistantSetting.update({
      where: { barberId },
      data: { collectionMode: 'none', depositPercent: null, holdMinutes: 15 },
    });
    await db.$disconnect();
  }
});

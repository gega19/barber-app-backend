const { test } = require('node:test');
const assert = require('node:assert/strict');

const enabled = process.env.CHAT_BOOKING_DB === '1';

test('la cita de chat se confirma, conserva el precio y libera el cupo al cancelarse', { skip: enabled ? false : 'define CHAT_BOOKING_DB=1 para usar la base local' }, async () => {
  const db = require('../src/config/prisma').default;
  const { ChatBookingError, createChatBooking, listChatServices, listChatSlots } = require('../src/services/chat-booking');
  const { externalRef } = require('../src/services/assistant-activation');
  const createdIds = [];
  let serviceId = '';
  let createdService = false;
  let originalPrice = 0;
  const date = '2027-06-14';
  const time = '17:00';
  const phone = '+58 412 0007788';

  try {
    const setting = await db.assistantSetting.findFirst({
      where: { bookings: true, whatsappConnectorId: { not: null } },
    });
    assert.ok(setting, 'no hay un barbero con reservas por chat activas');
    const ref = externalRef(setting.barberId);
    const catalog = await listChatServices(ref);
    if (catalog.services.length === 0) {
      const service = await db.service.create({
        data: { barberId: setting.barberId, name: 'Corte de prueba', price: 20 },
      });
      serviceId = service.id;
      createdService = true;
      originalPrice = 20;
    } else {
      serviceId = catalog.services[0].id;
      originalPrice = catalog.services[0].price;
    }

    const hours = await db.barberAvailability.count({ where: { barberId: setting.barberId, dayOfWeek: 1, isAvailable: true } });
    assert.ok(hours > 0, 'el barbero activo no tiene horario de lunes');
    const open = await listChatSlots(ref, date);
    assert.equal(open.slots.some((slot) => slot.time === time), true);

    await assert.rejects(
      () => listChatSlots('bartop:', date),
      (error) => error instanceof ChatBookingError && error.status === 404,
    );
    await assert.rejects(
      () => listChatSlots(ref, '2027-13-40'),
      (error) => error instanceof ChatBookingError && error.status === 400,
    );
    const closed = await db.barber.findFirst({ where: { id: { not: setting.barberId } } });
    if (closed) {
      await assert.rejects(
        () => listChatSlots(externalRef(closed.id), date),
        (error) => error instanceof ChatBookingError && error.status === 403,
      );
    }

    const first = await createChatBooking({
      externalRef: ref,
      serviceId,
      date,
      time,
      clientName: 'Gabriel',
      clientPhone: phone,
      requestId: 'prueba-borde-1',
    });
    createdIds.push(first.id);
    assert.equal(first.replayed, false);
    assert.equal(first.status, 'CONFIRMED');
    assert.equal(first.paymentStatus, 'NOT_REQUIRED');
    assert.equal(first.service.price, originalPrice);
    assert.equal((await listChatSlots(ref, date)).slots.some((slot) => slot.time === time), false);

    await db.service.update({ where: { id: serviceId }, data: { price: originalPrice + 15 } });
    const repeated = await createChatBooking({
      externalRef: ref,
      serviceId,
      date,
      time,
      clientName: 'Gabriel',
      clientPhone: '584120007788',
      requestId: 'prueba-borde-2',
    });
    assert.equal(repeated.id, first.id);
    assert.equal(repeated.replayed, true);
    assert.equal(repeated.service.price, originalPrice);

    await assert.rejects(
      () => createChatBooking({
        externalRef: ref,
        serviceId,
        date,
        time: '16:00',
        clientName: 'Gabriel',
        clientPhone: phone,
        requestId: 'prueba-borde-1',
      }),
      (error) => error instanceof ChatBookingError && error.status === 409,
    );
    await assert.rejects(
      () => createChatBooking({
        externalRef: ref,
        serviceId,
        date,
        time,
        clientName: 'Otra persona',
        clientPhone: '+58 414 9998877',
        requestId: 'prueba-borde-3',
      }),
      (error) => error instanceof ChatBookingError && error.status === 409,
    );
    assert.equal(await db.appointment.count({ where: { chatRequestId: 'prueba-borde-1' } }), 1);

    await db.appointment.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
    assert.equal((await listChatSlots(ref, date)).slots.some((slot) => slot.time === time), true);
    const reopened = await createChatBooking({
      externalRef: ref,
      serviceId,
      date,
      time,
      clientName: 'Gabriel',
      clientPhone: phone,
      requestId: 'prueba-borde-4',
    });
    createdIds.push(reopened.id);
    const cancelled = await db.appointment.findUnique({ where: { id: first.id } });
    assert.notEqual(reopened.id, first.id);
    assert.equal(reopened.status, 'CONFIRMED');
    assert.equal(reopened.service.price, originalPrice + 15);
    assert.equal(cancelled.agreedPrice, originalPrice);
  } finally {
    if (serviceId) {
      await db.service.update({ where: { id: serviceId }, data: { price: originalPrice } }).catch(() => {});
    }
    if (createdIds.length > 0) {
      await db.appointment.deleteMany({ where: { id: { in: createdIds } } });
    }
    if (createdService && serviceId) {
      await db.service.delete({ where: { id: serviceId } }).catch(() => {});
    }
    await db.$disconnect();
  }
});

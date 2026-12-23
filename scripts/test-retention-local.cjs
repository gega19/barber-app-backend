const assert = require('node:assert/strict');
require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:3000/api';
const local = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
assert(local(new URL(base).hostname) && local(new URL(process.env.DATABASE_URL).hostname), 'Local API and database required');
assert(process.env.NODE_ENV !== 'production', 'Do not run in production');
const db = new PrismaClient();
const tag = `retention-${randomUUID()}`;
const ids = {};
let checks = 0;
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }
function token(user) { return jwt.sign({ userId: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: '10m' }); }
async function request(path, actor, method = 'GET', body) {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${token(actor)}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() };
}
(async () => {
  try {
    for (let attempt = 0; attempt < 20; attempt++) {
      try { if ((await fetch(base.replace(/\/api$/, '') + '/health')).ok) break; } catch (_) { /* wait for local watcher */ }
      if (attempt === 19) throw new Error('Local API did not become ready');
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    const owner = await db.user.create({ data: { name: 'Cliente de prueba', email: `${tag}@example.invalid`, password: randomUUID(), role: 'USER' } }); ids.owner = owner.id;
    const other = await db.user.create({ data: { name: 'Otro cliente', email: `other-${tag}@example.invalid`, password: randomUUID(), role: 'USER' } }); ids.other = other.id;
    const barberUser = await db.user.create({ data: { name: 'Barbero de prueba', email: `barber-${tag}@example.invalid`, password: randomUUID(), role: 'BARBER' } }); ids.barberUser = barberUser.id;
    ids.barber = (await db.barber.create({ data: { name: barberUser.name, email: barberUser.email, specialty: 'Corte', experienceYears: 2, location: 'Caracas', image: '', country: 'VE', price: 15 } })).id;
    ids.service = (await db.service.create({ data: { barberId: ids.barber, name: 'Corte de prueba', price: 15 } })).id;
    ids.payment = (await db.barberPaymentOption.create({ data: { barberId: ids.barber, kind: 'CUSTOM', label: 'Pago de prueba' } })).id;
    const firstDate = new Date(); firstDate.setUTCDate(firstDate.getUTCDate() + 3); firstDate.setUTCHours(0,0,0,0);
    const secondDate = new Date(firstDate); secondDate.setUTCDate(secondDate.getUTCDate() + 1);
    for (const date of [firstDate, secondDate]) await db.barberAvailabilityException.create({ data: { barberId: ids.barber, date, isAvailable: true, startTime: '08:00', endTime: '18:00' } });
    const first = firstDate.toISOString().slice(0,10), second = secondDate.toISOString().slice(0,10);
    const booking = { barberId: ids.barber, serviceId: ids.service, date: first, time: '09:00', paymentMethod: ids.payment, notes: 'Laterales al 0,5', referenceImageUrl: 'https://example.invalid/reference.jpg' };
    const create = await request('/appointments', owner, 'POST', booking); assert.equal(create.status, 201, JSON.stringify(create.body)); ids.a = create.body.data.id;
    await db.appointment.update({ where: { id: ids.a }, data: { status: 'CONFIRMED', paymentStatus: 'VERIFIED', reminder24hSentAt: new Date(), reminder1hSentAt: new Date() } });
    const move = (id, actor, date, time) => request(`/appointments/${id}/reschedule`, actor, 'PUT', { date, time });
    await check('rescheduling requires authentication and ownership', async () => {
      assert.equal((await move(ids.a, null, second, '10:00')).status, 401);
      assert.equal((await move(ids.a, other, second, '10:00')).status, 403);
      assert.equal((await request(`/appointments/${ids.a}`, other)).status, 403);
    });
    await check('calendar and time validation rejects invalid or past targets', async () => {
      assert.equal((await move(ids.a, owner, '2026-02-30', '10:00')).status, 400);
      assert.equal((await move(ids.a, owner, second, '25:99')).status, 400);
      assert.equal((await move(ids.a, owner, '2020-01-01', '10:00')).status, 400);
    });
    await check('rescheduling preserves identity, payment, notes and image and resets reminders', async () => {
      const result = await move(ids.a, owner, second, '10:00'); assert.equal(result.status, 200, JSON.stringify(result.body)); assert.equal(result.body.data.id, ids.a);
      const row = await db.appointment.findUnique({ where: { id: ids.a } });
      assert.equal(row.time, '10:00'); assert.equal(row.serviceId, ids.service); assert.equal(row.paymentStatus, 'VERIFIED'); assert.equal(row.barberPaymentOptionId, ids.payment); assert.equal(row.notes, booking.notes); assert.equal(row.referenceImageUrl, booking.referenceImageUrl);
      assert.equal(row.status, 'PENDING'); assert.equal(row.reminder24hSentAt, null); assert.equal(row.reminder1hSentAt, null);
      assert.equal(await db.appointmentReschedule.count({ where: { appointmentId: ids.a } }), 1);
    });
    await check('a successful change frees the original time and retrying is idempotent', async () => {
      const old = await request(`/barber-availability/${ids.barber}/slots?date=${first}`, owner); assert(old.body.data.availableSlots.includes('09:00'));
      assert.equal((await move(ids.a, owner, second, '10:00')).status, 200);
      assert.equal(await db.appointmentReschedule.count({ where: { appointmentId: ids.a } }), 1);
    });
    const another = await request('/appointments', owner, 'POST', { ...booking, date: second, time: '11:00' }); assert.equal(another.status, 201); ids.b = another.body.data.id;
    await check('an occupied destination leaves the original appointment intact', async () => {
      assert.equal((await move(ids.a, owner, second, '11:00')).status, 409);
      assert.equal((await db.appointment.findUnique({ where: { id: ids.a } })).time, '10:00');
      assert.equal(await db.appointmentReschedule.count({ where: { appointmentId: ids.a } }), 1);
    });
    await check('concurrent changes cannot occupy the same time', async () => {
      const results = await Promise.all([move(ids.a, owner, second, '12:00'), move(ids.b, owner, second, '12:00')]);
      assert.deepEqual(results.map(result => result.status).sort(), [200,409]);
      assert.equal(await db.appointment.count({ where: { barberId: ids.barber, date: secondDate, time: '12:00', status: { not: 'CANCELLED' } } }), 1);
      const loser = results[0].status === 409 ? ids.a : ids.b;
      assert.equal((await db.appointment.findUnique({ where: { id: loser } })).time, loser === ids.a ? '10:00' : '11:00');
    });
    await check('completed, cancelled and elapsed appointments cannot be moved', async () => {
      for (const status of ['COMPLETED','CANCELLED']) {
        await db.appointment.update({ where: { id: ids.a }, data: { status } });
        assert.equal((await move(ids.a, owner, second, '14:00')).status, 409);
      }
      const yesterday = new Date(firstDate); yesterday.setUTCDate(yesterday.getUTCDate() - 10);
      await db.appointment.update({ where: { id: ids.a }, data: { status: 'PENDING', date: yesterday } });
      assert.equal((await move(ids.a, owner, second, '14:00')).status, 409);
      await db.appointment.update({ where: { id: ids.a }, data: { date: secondDate, status: 'PENDING' } });
    });
    await check('the barber can move an owned appointment and read only their agenda', async () => {
      assert.equal((await move(ids.b, barberUser, second, '15:00')).status, 200);
      const agenda = await request(`/retention/agenda/${ids.barber}?date=${second}`, barberUser); assert.equal(agenda.status, 200); assert(agenda.body.data.appointments.some(item => item.id === ids.a)); assert(agenda.body.data.slots.includes('16:00'));
      const own = agenda.body.data.appointments.find(item => item.id === ids.a); assert.equal(typeof own.userId, 'string'); assert.equal(typeof own.totalPrice, 'number'); assert.equal(own.rewardLabel, null);
      assert.equal((await request(`/retention/agenda/${ids.barber}`, other)).status, 403);
      assert.equal((await request(`/barber-dashboard/${ids.barber}/daily`, other)).status, 403);
      assert.equal((await request(`/barber-dashboard/${ids.barber}/daily`, barberUser)).status, 200);
    });
    const preference = { notes: 'Conservar el largo arriba', referenceImageUrl: booking.referenceImageUrl, intervalDays: 14 };
    const path = `/retention/preferences/${ids.barber}`;
    await check('preferences are private and unsafe inputs are rejected', async () => {
      assert.equal((await request(path, owner, 'PUT', { ...preference, intervalDays: 1 })).status, 400);
      assert.equal((await request(path, owner, 'PUT', { ...preference, referenceImageUrl: 'javascript:alert(1)' })).status, 400);
      assert.equal((await request(path, owner, 'PUT', { ...preference, notes: 'x'.repeat(1001) })).status, 400);
      assert.equal((await request(path, owner, 'PUT', preference)).status, 200);
      assert.equal((await request(path, other)).body.data.notes, '');
      assert.equal((await request(path, owner)).body.data.notes, preference.notes);
      assert.equal((await request(`/appointments/${ids.a}`, owner)).body.data.notes, booking.notes);
    });
    await check('profile lists only own preferences and searching never exposes another client notes', async () => {
      assert.equal((await request('/retention/preferences', null)).status, 401);
      const own = await request('/retention/preferences', owner);
      assert.equal(own.status, 200);
      assert.equal(own.body.data.find(item => item.id === ids.barber).preference.notes, preference.notes);
      const otherList = await request('/retention/preferences', other);
      assert(!otherList.body.data.some(item => item.id === ids.barber));
      const found = await request('/retention/preferences?search=Barbero%20de%20prueba', other);
      assert.equal(found.status, 200);
      assert.equal(found.body.data.find(item => item.id === ids.barber).preference, null);
    });
    await check('completing a visit schedules the next cut automatically', async () => {
      const visited = new Date(); visited.setUTCDate(visited.getUTCDate() - 2); visited.setUTCHours(0,0,0,0);
      await db.appointment.update({ where: { id: ids.b }, data: { date: visited } });
      const result = await request(`/appointments/${ids.b}/attend`, barberUser, 'PUT');
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const saved = await request(path, owner);
      const expected = new Date(visited); expected.setUTCDate(expected.getUTCDate() + 14);
      assert.equal(saved.body.data.nextReminderAt.slice(0,10), expected.toISOString().slice(0,10));
      await db.appointment.update({ where: { id: ids.b }, data: { status: 'PENDING', date: secondDate } });
    });
    const completedDate = new Date(); completedDate.setUTCDate(completedDate.getUTCDate() - 30); completedDate.setUTCHours(0,0,0,0);
    ids.completed = (await db.appointment.create({ data: { userId: owner.id, barberId: ids.barber, serviceId: ids.service, barberPaymentOptionId: ids.payment, date: completedDate, time: '10:00', status: 'COMPLETED' } })).id;
    await check('opted-in reminders use the last completed visit and are hidden while a new booking exists', async () => {
      const saved = await request(path, owner, 'PUT', preference); assert.equal(saved.status, 200);
      const expected = new Date(completedDate); expected.setUTCDate(expected.getUTCDate() + 14);
      assert.equal(saved.body.data.nextReminderAt.slice(0,10), expected.toISOString().slice(0,10));
      const home = await request('/retention/home', owner); assert.equal(home.status, 200); assert.equal(home.body.data.lastAppointment.id, ids.completed); assert.equal(home.body.data.reminders.length, 0);
    });
    await check('due reminders appear in-app and can be disabled', async () => {
      await db.appointment.updateMany({ where: { id: { in: [ids.a, ids.b] } }, data: { status: 'CANCELLED' } });
      assert.equal((await request('/retention/home', owner)).body.data.reminders.length, 1);
      const saved = await request(path, owner, 'PUT', { ...preference, intervalDays: null }); assert.equal(saved.status, 200); assert.equal(saved.body.data.nextReminderAt, null);
      assert.equal((await request('/retention/home', owner)).body.data.reminders.length, 0);
    });
    console.log(`${checks} retention integration checks passed.`);
  } finally {
    if (ids.barber) await db.appointment.deleteMany({ where: { barberId: ids.barber } });
    if (ids.barber) await db.barberAvailabilityException.deleteMany({ where: { barberId: ids.barber } });
    if (ids.barber) await db.barberPaymentOption.deleteMany({ where: { barberId: ids.barber } });
    if (ids.barber) await db.service.deleteMany({ where: { barberId: ids.barber } });
    if (ids.barber) await db.barberPeriodPoints.deleteMany({ where: { barberId: ids.barber } });
    if (ids.barber) await db.barber.delete({ where: { id: ids.barber } });
    await db.user.deleteMany({ where: { id: { in: [ids.owner,ids.other,ids.barberUser].filter(Boolean) } } });
    await db.$disconnect();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });

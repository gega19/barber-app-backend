// Integration checks against a running local API. Creates and removes only its own fixtures.
const assert = require('node:assert/strict');
require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:3000/api';
const local = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
assert(local(new URL(base).hostname), 'Use a local API only');
assert(local(new URL(process.env.DATABASE_URL).hostname), 'Use a local database only');
assert(process.env.NODE_ENV !== 'production', 'Do not run in production');
const db = new PrismaClient();
const tag = `phase1-${randomUUID()}`;
const ids = {};
let checks = 0;
async function request(path, options = {}) {
  const response = await fetch(`${base}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
  return { status: response.status, body: await response.json() };
}
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }
async function main() {
  try {
    ids.shop = (await db.workplace.create({ data: { name: tag, address: 'Local integration fixture', city: 'Caracas', country: 'VE' } })).id;
    const barberData = { name: 'Bartop integration fixture', email: `${tag}@example.invalid`, specialty: 'Corte', experienceYears: 1, location: 'Caracas', image: '', workplaceId: ids.shop, country: 'VE', price: 20 };
    ids.barber = (await db.barber.create({ data: barberData })).id;
    ids.other = (await db.barber.create({ data: { ...barberData, email: `other-${tag}@example.invalid` } })).id;
    ids.service = (await db.service.create({ data: { barberId: ids.barber, name: 'Corte de prueba', price: 15 } })).id;
    ids.foreignService = (await db.service.create({ data: { barberId: ids.other, name: 'Otro servicio', price: 25 } })).id;
    ids.payment = (await db.barberPaymentOption.create({ data: { barberId: ids.barber, kind: 'CUSTOM', label: 'Efectivo de prueba', instructions: { instructions: 'Pagar al terminar el servicio.' } } })).id;
    ids.foreignPayment = (await db.barberPaymentOption.create({ data: { barberId: ids.other, kind: 'CUSTOM', label: 'Otro pago' } })).id;
    ids.user = (await db.user.create({ data: { email: `user-${tag}@example.invalid`, name: 'Cliente de prueba', password: randomUUID(), role: 'USER' } })).id;
    ids.admin = (await db.user.create({ data: { email: `admin-${tag}@example.invalid`, name: 'Admin de prueba', password: randomUUID(), role: 'ADMIN' } })).id;
    const date = new Date(); date.setUTCDate(date.getUTCDate() + 3); date.setUTCHours(0, 0, 0, 0);
    const ymd = date.toISOString().slice(0, 10);
    await db.barberAvailabilityException.create({ data: { barberId: ids.barber, date, isAvailable: true, startTime: '08:00', endTime: '18:00' } });
    let registeredAppointmentId;
    const clientToken = jwt.sign({ userId: ids.user, email: `user-${tag}@example.invalid`, role: 'USER' }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const booking = { barberId: ids.barber, serviceId: ids.service, date: ymd, time: '09:00', paymentMethod: ids.payment, clientName: 'Cliente invitado', clientPhone: '+58 412 0000000' };
    const post = data => request('/appointments', { method: 'POST', body: JSON.stringify(data) });
    await check('workplace resolves before choosing a barber', async () => {
      const shop = await request(`/workplaces/public/${ids.shop}`); assert.equal(shop.status, 200); assert.equal(shop.body.data.id, ids.shop);
      const team = await request(`/barbers/workplace/${ids.shop}`); assert.equal(team.status, 200); assert(team.body.data.some(barber => barber.id === ids.barber));
    });
    await check('barber cards expose the service minimum and the latest portfolio photo', async () => {
      await db.barberMedia.create({ data: { barberId: ids.barber, type: 'IMAGE', url: 'https://example.invalid/portfolio.jpg' } });
      const result = await request(`/barbers/${ids.barber}`);
      assert.equal(result.status, 200);
      assert.equal(result.body.data.startingPrice, 15);
      assert.equal(result.body.data.coverImage, 'https://example.invalid/portfolio.jpg');
      assert(result.body.data.priceCurrencySymbol);
    });
    await check('payment options belong to the selected barber', async () => {
      const result = await request(`/payment-methods?barberId=${ids.barber}`); assert.equal(result.status, 200); assert.deepEqual(result.body.data.map(method => method.id), [ids.payment]);
    });
    await check('rejects incomplete guest details', async () => { assert.equal((await post({ ...booking, clientName: ' ', clientPhone: 'x' })).status, 400); });
    await check('rejects services from another barber', async () => { assert.equal((await post({ ...booking, serviceId: ids.foreignService })).status, 400); });
    await check('rejects payment options from another barber', async () => { assert.equal((await post({ ...booking, paymentMethod: ids.foreignPayment })).status, 400); });
    await check('rejects malformed time', async () => { assert.equal((await post({ ...booking, time: '25:90' })).status, 400); });
    await check('rejects past dates', async () => { assert.equal((await post({ ...booking, date: '2020-01-01' })).status, 400); });
    await check('guest can reserve without registering', async () => {
      const result = await post(booking); assert.equal(result.status, 201, JSON.stringify(result.body)); assert.equal(result.body.data.status, 'PENDING');
    });
    await check('occupied time disappears from availability', async () => {
      const result = await request(`/barber-availability/${ids.barber}/slots?date=${ymd}`); assert.equal(result.status, 200); assert(!result.body.data.availableSlots.includes('09:00'));
    });
    await check('duplicate reservation returns a conflict', async () => { assert.equal((await post(booking)).status, 409); });
    await check('signed-in client can reserve with their account', async () => {
      const token = clientToken;
      const { clientName, clientPhone, ...registered } = booking;
      const result = await request('/appointments', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ ...registered, time: '10:00' }) });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      registeredAppointmentId = result.body.data.id;
      const saved = await db.appointment.findUnique({ where: { id: result.body.data.id } }); assert.equal(saved.userId, ids.user);
    });
    await check('cancelling a reservation releases its slot without deleting its history', async () => {
      const cancelled = await request(`/appointments/${registeredAppointmentId}/cancel`, { method: 'PUT', headers: { Authorization: `Bearer ${clientToken}` } });
      assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
      const available = await request(`/barber-availability/${ids.barber}/slots?date=${ymd}`);
      assert(available.body.data.availableSlots.includes('10:00'));
      const replacement = await post({ ...booking, time: '10:00' });
      assert.equal(replacement.status, 201, JSON.stringify(replacement.body));
      assert.equal((await db.appointment.findUnique({ where: { id: registeredAppointmentId } })).status, 'CANCELLED');
    });
    await check('concurrent requests cannot reserve the same slot twice', async () => {
      const results = await Promise.all([post({ ...booking, time: '11:00' }), post({ ...booking, time: '11:00' })]);
      assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
      assert.equal(await db.appointment.count({ where: { barberId: ids.barber, date, time: '11:00', status: { not: 'CANCELLED' } } }), 1);
    });
    await check('dashboard reports persisted totals and separate currencies', async () => {
      const token = jwt.sign({ userId: ids.admin, email: `admin-${tag}@example.invalid`, role: 'ADMIN' }, process.env.JWT_SECRET, { expiresIn: '5m' });
      const result = await request('/stats/dashboard', { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(result.status, 200, JSON.stringify(result.body)); assert.equal(result.body.data.totalUsers, await db.user.count()); assert(Array.isArray(result.body.data.revenueByCurrency));
    });
    console.log(`${checks} booking and dashboard checks passed.`);
  } finally {
    const barberIds = [ids.barber, ids.other].filter(Boolean);
    if (barberIds.length) {
      await db.analyticsEvent.deleteMany({ where: { properties: { path: ['barberId'], equals: ids.barber } } });
      await db.appointment.deleteMany({ where: { barberId: { in: barberIds } } });
      await db.barberAvailabilityException.deleteMany({ where: { barberId: { in: barberIds } } });
      await db.barberPaymentOption.deleteMany({ where: { barberId: { in: barberIds } } });
      await db.service.deleteMany({ where: { barberId: { in: barberIds } } });
      await db.barber.deleteMany({ where: { id: { in: barberIds } } });
    }
    await db.user.deleteMany({ where: { id: { in: [ids.user, ids.admin].filter(Boolean) } } });
    if (ids.shop) await db.workplace.delete({ where: { id: ids.shop } });
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });

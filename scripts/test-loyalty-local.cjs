// Needs a local API started with LOYALTY_BARBER_IDS=loyalty-pilot. Creates and removes only its own fixtures.
const assert = require('node:assert/strict');
require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:3000/api';
const local = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
assert(local(new URL(base).hostname) && local(new URL(process.env.DATABASE_URL).hostname), 'Local API and database only');
assert(process.env.NODE_ENV !== 'production', 'Do not run in production');
const db = new PrismaClient();
const tag = randomUUID().slice(0, 8);
const pilot = 'loyalty-pilot', outside = `loyalty-out-${tag}`;
const users = {};
async function call(path, who, method = 'GET', body) {
  const token = who && jwt.sign({ userId: who.id, email: who.email, role: 'USER' }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  const json = await response.json();
  return { status: response.status, data: json.data, message: json.message };
}
let checks = 0;
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }
async function main() {
  const user = async (key, extra) => { users[key] = await db.user.create({ data: { email: `${key}-${tag}@example.invalid`, name: `Prueba ${key}`, password: randomUUID(), role: 'USER', ...extra } }); };
  const barber = (id, email) => db.barber.create({ data: { id, email, name: `Barbero ${id}`, specialty: 'Corte', experienceYears: 1, location: 'Caracas', image: '', country: 'VE', price: 20 } });
  try {
    for (const key of ['barber', 'out', 'ana', 'luis', 'eva']) await user(key);
    await barber(pilot, users.barber.email); await barber(outside, users.out.email);
    const cut = await db.service.create({ data: { barberId: pilot, name: 'Corte', price: 10 } });
    const beard = await db.service.create({ data: { barberId: pilot, name: 'Corte y barba', price: 15 } });
    const payment = await db.barberPaymentOption.create({ data: { barberId: pilot, kind: 'CUSTOM', label: 'Efectivo' } });
    const day = offset => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + offset); return d; };
    await db.barberAvailabilityException.create({ data: { barberId: pilot, date: day(3), isAvailable: true, startTime: '08:00', endTime: '18:00' } });
    let clock = 0;
    const visit = async (client, barberId = pilot) => {
      const row = await db.appointment.create({ data: { barberId, serviceId: barberId === pilot ? cut.id : null, date: day(-2 - clock++), time: '10:00', status: 'CONFIRMED', totalPrice: 10, ...client } });
      const done = await call(`/appointments/${row.id}/attend`, barberId === pilot ? users.barber : users.out, 'PUT');
      assert.equal(done.status, 200, done.message);
      return row.id;
    };
    const mine = async who => (await call('/loyalty/mine', who)).data;
    const book = (who, time, rewardId, serviceId = cut.id) => call('/appointments', who, 'POST', { barberId: pilot, serviceId, date: day(3).toISOString().slice(0, 10), time, paymentMethod: payment.id, rewardId });
    const program = { isActive: true, delivery: 'auto', stampDays: null, rewardDays: 60, rewards: [{ visits: 2, type: 'percent', percent: 20 }, { visits: 4, type: 'free', serviceIds: [cut.id] }] };
    const save = change => call('/loyalty/program', users.barber, 'PUT', { ...program, ...change });
    let prize;

    await check('only the pilot barber can create a card', async () => {
      assert.equal((await call('/loyalty/program', users.out)).data.enabled, false);
      assert.equal((await call('/loyalty/program', users.out, 'PUT', program)).status, 403);
      assert.equal((await call('/loyalty/program', users.ana)).status, 403);
      assert.equal((await call('/loyalty/program')).status, 401);
      assert.equal((await save({ rewards: [{ visits: 4, type: 'free', serviceIds: ['ajeno'] }] })).status, 400);
      const before = await visit({ userId: users.ana.id });
      assert.equal((await mine(users.ana)).cards.length, 0);
      assert.equal((await save()).status, 200);
      assert.equal(await db.loyaltyStamp.count({ where: { appointmentId: before } }), 0);
      assert.equal((await call(`/loyalty/public/${pilot}`)).data.rewards.length, 2);
      assert.equal((await call(`/loyalty/public/${outside}`)).data, null);
    });
    await check('each completed visit stamps once and both prizes arrive in order', async () => {
      const first = await visit({ userId: users.ana.id });
      await call(`/appointments/${first}/attend`, users.barber, 'PUT');
      let state = await mine(users.ana);
      assert.equal(state.cards[0].stamps.length, 1); assert.equal(state.rewards.length, 0);
      await visit({ userId: users.ana.id });
      state = await mine(users.ana);
      assert.deepEqual(state.rewards.map(item => item.label), ['20 % menos']);
      await visit({ userId: users.ana.id }); await visit({ userId: users.ana.id });
      state = await mine(users.ana);
      assert.equal(state.cards.length, 0); assert.deepEqual(state.rewards.map(item => item.label).sort(), ['20 % menos', 'Corte gratis']);
      prize = state.rewards.find(item => item.type === 'free');
    });
    await check('concurrent completions never lose or repeat a stamp', async () => {
      const rows = await Promise.all([20, 21, 22].map(n => db.appointment.create({ data: { barberId: pilot, serviceId: cut.id, userId: users.luis.id, date: day(-n), time: '15:00', status: 'CONFIRMED' } })));
      await Promise.all(rows.flatMap(row => [1, 2].map(() => call(`/appointments/${row.id}/attend`, users.barber, 'PUT'))));
      const state = await mine(users.luis);
      assert.equal(state.cards.length, 1); assert.equal(state.cards[0].stamps.length, 3); assert.equal(state.rewards.length, 1);
    });
    await check('a prize belongs to its client and covers only the chosen service', async () => {
      assert.equal((await book(users.luis, '09:00', prize.id)).status, 404);
      assert.equal((await book(users.ana, '09:00', prize.id, beard.id)).status, 409);
      assert.equal(await db.appointment.count({ where: { barberId: pilot, date: day(3) } }), 0);
    });
    await check('booking with the prize costs zero, replaces the promotion and cannot be reused', async () => {
      await db.promotion.create({ data: { title: 'P', description: 'P', code: tag, discount: 50, validFrom: day(-1), validUntil: day(9), barberId: pilot } });
      const results = await Promise.all([book(users.ana, '09:00', prize.id), book(users.ana, '10:00', prize.id)]);
      assert.deepEqual(results.map(item => item.status).sort(), [201, 409]);
      const saved = results.find(item => item.status === 201).data;
      assert.deepEqual([saved.basePrice, saved.discountAmount, saved.totalPrice, saved.rewardLabel], [10, 10, 0, 'Corte gratis']);
      prize.booking = saved.id;
    });
    await check('cancelling returns the prize and it can be booked again', async () => {
      assert.equal((await call(`/appointments/${prize.booking}/cancel`, users.ana, 'PUT')).status, 200);
      assert.equal((await mine(users.ana)).rewards.find(item => item.id === prize.id).status, 'AVAILABLE');
      const again = await book(users.ana, '11:00', prize.id); assert.equal(again.status, 201, again.message);
      prize.booking = again.data.id;
    });
    await check('a visit paid with a prize cannot move past its expiry', async () => {
      await db.barberAvailabilityException.create({ data: { barberId: pilot, date: day(5), isAvailable: true, startTime: '08:00', endTime: '18:00' } });
      const move = () => call(`/appointments/${prize.booking}/reschedule`, users.ana, 'PUT', { date: day(5).toISOString().slice(0, 10), time: '11:00' });
      const { expiresAt } = await db.loyaltyReward.findUnique({ where: { id: prize.id } });
      await db.loyaltyReward.update({ where: { id: prize.id }, data: { expiresAt: day(4) } });
      assert.equal((await move()).status, 409);
      await db.loyaltyReward.update({ where: { id: prize.id }, data: { expiresAt } });
      const moved = await move(); assert.equal(moved.status, 200, moved.message);
    });
    await check('attending the free visit spends the prize, gives no stamp and earns no revenue', async () => {
      await db.appointment.update({ where: { id: prize.booking }, data: { date: day(-1) } });
      const revenue = async () => (await call(`/barber-dashboard/${pilot}/daily?date=${day(-1).toISOString().slice(0, 10)}`, users.barber)).data;
      assert.equal((await call(`/appointments/${prize.booking}/attend`, users.barber, 'PUT')).status, 200);
      assert.equal((await db.loyaltyReward.findUnique({ where: { id: prize.id } })).status, 'USED');
      const state = await mine(users.ana);
      assert.equal(state.cards.length, 0); assert.equal(state.rewards.length, 1);
      const daily = await revenue(); if (daily) assert.equal(daily.revenue, 0); else console.log('  (dashboard route not checked)');
    });
    await check('stamps saved by phone wait for the verified owner and join their card', async () => {
      const guest = { clientName: 'Eva', clientPhone: `0412 ${tag.replace(/\D/g, '0').slice(0, 7).padEnd(7, '1')}` };
      const phone = `+58${guest.clientPhone.replace(/\D/g, '').slice(1)}`;
      await visit(guest);
      await visit({ userId: users.eva.id });
      await db.user.update({ where: { id: users.eva.id }, data: { phone } });
      assert.equal((await mine(users.eva)).cards[0].stamps.length, 1);
      await db.user.update({ where: { id: users.eva.id }, data: { phoneVerifiedAt: new Date() } });
      const state = await mine(users.eva);
      assert.equal(state.cards.length, 1); assert.equal(state.cards[0].stamps.length, 2); assert.equal(state.rewards.length, 1);
      await visit(guest);
      assert.equal((await mine(users.eva)).cards[0].stamps.length, 3);
    });
    await check('changing or pausing the program respects cards and prizes already earned', async () => {
      assert.equal((await save({ rewards: [{ visits: 8, type: 'free' }] })).status, 200);
      await visit({ userId: users.luis.id });
      assert.equal((await mine(users.luis)).rewards.length, 2);
      assert.equal((await save({ isActive: false })).status, 200);
      await visit({ userId: users.eva.id });
      const eva = await mine(users.eva);
      assert.equal(eva.rewards.length, 1);
      assert.equal(await db.loyaltyStamp.count({ where: { card: { userId: users.eva.id } } }), 3);
      const booked = await book(users.eva, '12:00', eva.rewards[0].id); assert.equal(booked.status, 201, booked.message); assert.equal(booked.data.totalPrice, 8);
    });
    await check('manual delivery stamps only the clients who received a card', async () => {
      await db.loyaltyCard.deleteMany({ where: { program: { barberId: pilot } } });
      assert.equal((await save({ delivery: 'manual', rewards: [{ visits: 2, type: 'free' }] })).status, 200);
      await visit({ userId: users.ana.id });
      assert.equal((await mine(users.ana)).cards.length, 0);
      const clients = (await call('/loyalty/clients', users.barber)).data;
      assert.deepEqual(clients.filter(item => item.userId).map(item => item.userId).sort(), [users.ana.id, users.luis.id, users.eva.id].sort());
      assert.equal((await call('/loyalty/cards', users.barber, 'POST', { userId: users.out.id })).status, 404);
      assert.equal((await call('/loyalty/cards', users.barber, 'POST', { userId: users.ana.id })).status, 200);
      assert.equal((await call('/loyalty/cards', users.barber, 'POST', { userId: users.ana.id })).status, 409);
      await visit({ userId: users.ana.id });
      assert.equal((await mine(users.ana)).cards[0].stamps.length, 1);
    });
    await check('an overdue card restarts instead of paying', async () => {
      await db.loyaltyCard.updateMany({ where: { userId: users.ana.id, status: 'ACTIVE' }, data: { expiresAt: day(-1) } });
      assert.equal((await mine(users.ana)).cards.length, 0);
      await visit({ userId: users.ana.id });
      const state = await mine(users.ana);
      assert.equal(state.cards[0].stamps.length, 1); assert.equal(state.rewards.length, 0);
    });
    console.log(`${checks} loyalty checks passed.`);
  } finally {
    await db.barber.deleteMany({ where: { id: { in: [pilot, outside] } } });
    await db.user.deleteMany({ where: { id: { in: Object.values(users).map(item => item.id) } } });
    await db.$disconnect();
  }
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });

// Needs a local API started with SMTP_HOST=127.0.0.1 SMTP_PORT=2525. Captures mail; nothing is delivered.
const assert = require('node:assert/strict');
const net = require('node:net');
require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:3000/api';
const local = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
assert(local(new URL(base).hostname) && local(new URL(process.env.DATABASE_URL).hostname), 'Local API and database only');
assert(process.env.NODE_ENV !== 'production', 'Do not run in production');
const db = new PrismaClient();
const inbox = [];
let refuse = false;
const smtp = net.createServer(socket => {
  let data = null, buffer = '';
  socket.on('error', () => undefined);
  socket.write('220 fake\r\n');
  socket.on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
      if (data !== null) {
        if (line === '.') { inbox.push(data); data = null; socket.write('250 ok\r\n'); } else data += `${line}\n`;
      } else if (/^EHLO/i.test(line)) socket.write('250-fake\r\n250 AUTH PLAIN\r\n');
      else if (/^AUTH/i.test(line)) socket.write('235 ok\r\n');
      else if (/^MAIL/i.test(line) && refuse) socket.write('550 refused\r\n');
      else if (/^DATA/i.test(line)) { data = ''; socket.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    }
  });
});
const pause = ms => new Promise(done => setTimeout(done, ms));
async function mails(count) {
  for (let i = 0; i < 30 && inbox.length < count; i++) await pause(100);
  await pause(300);
  assert.equal(inbox.length, count, `expected ${count} mails, got ${inbox.length}`);
}
async function call(path, method, token, body) {
  const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
let checks = 0;
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }
async function main() {
  await new Promise((done, fail) => smtp.once('error', fail).listen(2525, '127.0.0.1', done));
  const tag = `mail-${randomUUID()}`;
  const barberEmail = `${tag}@example.invalid`;
  const ids = {};
  try {
    ids.barber = (await db.barber.create({ data: { name: 'Barbero de prueba', email: barberEmail, specialty: 'Corte', experienceYears: 1, location: 'Caracas', image: '', country: 'VE', price: 20 } })).id;
    ids.user = (await db.user.create({ data: { email: barberEmail, name: 'Barbero de prueba', password: randomUUID(), role: 'USER' } })).id;
    const service = await db.service.create({ data: { barberId: ids.barber, name: 'Corte de prueba', price: 15 } });
    const payment = await db.barberPaymentOption.create({ data: { barberId: ids.barber, kind: 'CUSTOM', label: 'Efectivo' } });
    const date = new Date(); date.setUTCDate(date.getUTCDate() + 3); date.setUTCHours(0, 0, 0, 0);
    await db.barberAvailabilityException.create({ data: { barberId: ids.barber, date, isAvailable: true, startTime: '08:00', endTime: '18:00' } });
    const token = jwt.sign({ userId: ids.user, email: barberEmail, role: 'USER' }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const book = (time, auth) => call('/appointments', 'POST', auth, { barberId: ids.barber, serviceId: service.id, date: date.toISOString().slice(0, 10), time, paymentMethod: payment.id, clientName: 'Ana Prueba', clientPhone: '+58 412 0000000' });
    const row = id => db.appointment.findUnique({ where: { id } });
    const deposit = time => db.appointment.create({ data: { barberId: ids.barber, serviceId: service.id, date, time, clientName: 'Ana Prueba', status: 'PENDING', paymentStatus: 'PENDING', agreedPrice: 15, requiredAmount: 5, balanceDue: 15 } });
    let first;

    await check('a reservation emails the barber once and keeps the price', async () => {
      const result = await book('09:00'); assert.equal(result.status, 201, JSON.stringify(result.body));
      first = result.body.data.id;
      await mails(1);
      assert(inbox[0].includes(`To: ${barberEmail}`));
      const saved = await row(first);
      assert.deepEqual([saved.basePrice, saved.discountAmount, saved.totalPrice], [15, 0, 15]);
      assert(saved.barberEmailSentAt);
    });
    await check('an active promotion is stored in the reservation', async () => {
      await db.promotion.create({ data: { title: 'Prueba', description: 'Prueba', code: tag, discount: 20, validFrom: new Date(Date.now() - 864e5), validUntil: new Date(Date.now() + 864e5), barberId: ids.barber } });
      const result = await book('10:00'); assert.equal(result.status, 201);
      await mails(2);
      const saved = await row(result.body.data.id);
      assert.deepEqual([saved.basePrice, saved.discountAmount, saved.totalPrice], [15, 3, 12]);
    });
    await check('a rejected duplicate sends nothing', async () => { assert.equal((await book('10:00')).status, 409); await mails(2); });
    await check('a reservation the barber writes down sends nothing', async () => { assert.equal((await book('11:00', token)).status, 201); await mails(2); });
    await check('a deposit reservation waits, then sends one mail even if triggered together', async () => {
      const { emailBarberAboutBooking } = require('../dist/services/booking-email');
      const { id } = await deposit('12:00');
      await emailBarberAboutBooking(id); await mails(2);
      await db.appointment.update({ where: { id }, data: { paymentStatus: 'PARTIAL' } });
      await Promise.all([1, 2, 3].map(() => emailBarberAboutBooking(id))); await mails(3);
    });
    await check('a mail failure keeps the reservation', async () => {
      refuse = true;
      const result = await book('13:00'); assert.equal(result.status, 201);
      await pause(1000); refuse = false;
      const saved = await row(result.body.data.id);
      assert.equal(saved.status, 'PENDING'); assert.equal(saved.barberEmailSentAt, null); await mails(3);
    });
    await check('future and cancelled appointments cannot be attended', async () => {
      assert.equal((await call(`/appointments/${first}/attend`, 'PUT', token)).status, 409);
      await db.appointment.update({ where: { id: first }, data: { status: 'CANCELLED', date: new Date(Date.now() - 2 * 864e5) } });
      assert.equal((await call(`/appointments/${first}/attend`, 'PUT', token)).status, 409);
    });
    await check('a past appointment is attended once and a repeat is harmless', async () => {
      await db.appointment.update({ where: { id: first }, data: { status: 'CONFIRMED' } });
      assert.equal((await call(`/appointments/${first}/attend`, 'PUT', token)).status, 200);
      const before = (await row(first)).updatedAt.getTime();
      assert.equal((await call(`/appointments/${first}/attend`, 'PUT', token)).status, 200);
      const after = await row(first);
      assert.equal(after.status, 'COMPLETED'); assert.equal(after.updatedAt.getTime(), before);
    });
    console.log(`${checks} booking email checks passed.`);
  } finally {
    if (ids.barber) await db.barber.delete({ where: { id: ids.barber } });
    if (ids.user) await db.user.delete({ where: { id: ids.user } });
    await db.$disconnect();
    smtp.close();
  }
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });

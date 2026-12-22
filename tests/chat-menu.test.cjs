const { test } = require('node:test');
const assert = require('node:assert/strict');
const { acceptMenu, menuReply, pageRows, readTap, tap } = require('../src/services/chat-menu');
const { ChatBookingError } = require('../src/services/chat-booking');

const services = [
  { id: 'exp', name: 'Barber Experience', price: 4 },
  { id: 'barba', name: 'Barba sencilla', price: 1.5 },
  { id: 'casa', name: 'Corte a Domicilio', price: 5 },
];
const label = (time) => ({ time, label: time });

function world(over = {}) {
  const calls = { booked: [], told: [] };
  const source = {
    findBarber: async () => ({ id: 'b1', name: 'José Luis', email: 'x', greeting: '', today: '2026-12-22', clock: '15:00' }),
    findUpcoming: async () => null,
    tellBarber: async (...args) => { calls.told.push(args); },
    services: async () => ({ currency: 'USD', services }),
    slots: async (_ref, date) => ({ date, slots: date === '2026-12-23' ? [label('21:00'), label('22:00')] : [] }),
    book: async (data) => {
      calls.booked.push(data);
      return { id: 'cita', replayed: false, status: 'CONFIRMED', requiredAmount: null, paymentStatus: 'NOT_REQUIRED' };
    },
    ...over,
  };
  const say = (text, eventId = 'wamid.1') =>
    menuReply({ externalRef: 'bartop:b1', text, sender: '584120000000', name: 'Keyver', eventId }, source);
  return { say, calls };
}

function fits(reply) {
  if (reply.kind === 'list') {
    const rows = reply.sections.flatMap((section) => section.rows);
    assert.ok(rows.length >= 1 && rows.length <= 10, `filas: ${rows.length}`);
    assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
    for (const row of rows) {
      assert.ok(row.title.length >= 1 && row.title.length <= 24, row.title);
      assert.ok((row.description ?? '').length <= 72);
      assert.ok(row.id.length <= 200);
    }
    assert.ok(reply.button.length >= 1 && reply.button.length <= 20);
  }
  if (reply.kind === 'buttons') {
    assert.ok(reply.buttons.length >= 1 && reply.buttons.length <= 3);
    for (const { reply: item } of reply.buttons) assert.ok(item.title.length <= 20, item.title);
  }
  assert.ok(reply.header.length >= 1 && reply.header.length <= 60);
  assert.ok(reply.text.length >= 1 && reply.text.length <= 1024);
  return reply;
}

test('del saludo a la cita: servicios reales, día, hora y reserva', async () => {
  const { say, calls } = world();
  const hello = fits(await say('Hola'));
  assert.deepEqual(hello.sections[0].rows.slice(0, 3).map((row) => [row.title, row.description]), [
    ['Barber Experience', '$4'], ['Barba sencilla', '$1.50'], ['Corte a Domicilio', '$5'],
  ]);
  const days = fits(await say(hello.sections[0].rows[0].id));
  assert.equal(days.sections[0].rows[0].title, 'Mañana 23 dic');
  const hours = fits(await say(days.sections[0].rows[0].id));
  assert.deepEqual(hours.sections[0].rows.slice(0, 2).map((row) => row.title), ['21:00', '22:00']);
  const confirm = fits(await say(hours.sections[0].rows[1].id));
  assert.equal(calls.booked.length, 0);
  const done = fits(await say(confirm.buttons[0].reply.id));
  assert.match(done.text, /quedó reservada/);
  assert.equal(calls.booked.length, 1);
  assert.deepEqual(
    [calls.booked[0].serviceId, calls.booked[0].date, calls.booked[0].time, calls.booked[0].clientName, calls.booked[0].clientPhone],
    ['exp', '2026-12-23', '22:00', 'Keyver', '+584120000000'],
  );
  assert.match(calls.booked[0].requestId, /^[A-Za-z0-9._:-]{8,80}$/);
  assert.equal(calls.told.length, 1);
});

test('escribir en vez de tocar nunca reserva ni inventa', async () => {
  const { say, calls } = world();
  for (const text of ['Confirmo', 'que servicio hay', 'para las 10pm', '', '👍', 'bt', 'bt|book|exp|2026-13-40|22:00', 'bt|raro']) {
    const answer = fits(await say(text));
    assert.equal(answer.kind, 'list');
    assert.deepEqual(answer.sections[0].rows.slice(0, 3).map((row) => row.title), services.map((item) => item.name));
  }
  assert.equal(calls.booked.length, 0);
});

test('si la hora se ocupa no dice reservada y ofrece otras', async () => {
  const { say, calls } = world({ book: async () => { throw new ChatBookingError(409, 'ocupada'); } });
  const answer = fits(await say(tap.book('exp', '2026-12-23', '22:00')));
  assert.equal(answer.kind, 'list');
  assert.match(answer.text, /se acaba de ocupar/);
  assert.equal(calls.told.length, 0);
  const old = fits(await say(tap.confirm('exp', '2026-12-23', '08:00')));
  assert.match(old.text, /se acaba de ocupar/);
});

test('un botón viejo o de un servicio borrado vuelve a un paso válido', async () => {
  const { say } = world();
  assert.match(fits(await say(tap.days('borrado'))).text, /ya no está disponible/);
  assert.match(fits(await say(tap.hours('exp', '2026-12-01'))).text, /ya no está disponible/);
  assert.match(fits(await say(tap.confirm('exp', '2026-12-01', '10:00'))).text, /ya no está disponible/);
});

test('una falla inesperada sube como error, no como cita', async () => {
  const { say } = world({ book: async () => { throw new Error('sin base'); } });
  await assert.rejects(() => say(tap.book('exp', '2026-12-23', '22:00')), /sin base/);
});

test('una reserva repetida no avisa dos veces y una cancelada no se da por buena', async () => {
  const again = world({ book: async () => ({ id: 'c', replayed: true, status: 'CONFIRMED', requiredAmount: null }) });
  assert.match((await again.say(tap.book('exp', '2026-12-23', '22:00'))).text, /quedó reservada/);
  assert.equal(again.calls.told.length, 0);
  const gone = world({ book: async () => ({ id: 'c', replayed: true, status: 'CANCELLED', requiredAmount: null }) });
  assert.equal((await gone.say(tap.book('exp', '2026-12-23', '22:00'))).kind, 'list');
});

test('con pago pendiente dice que falta el pago', async () => {
  const { say } = world({ book: async () => ({ id: 'c', replayed: false, status: 'PENDING', requiredAmount: 2, paymentStatus: 'PENDING' }) });
  const answer = fits(await say(tap.book('exp', '2026-12-23', '22:00')));
  assert.match(answer.text, /falta el pago de \$2/);
  assert.doesNotMatch(answer.text, /quedó reservada/);
});

test('quien ya tiene cita la ve, y puede pedir otra o hablar con el barbero', async () => {
  const { say } = world({ findUpcoming: async () => ({ date: '2026-12-23', time: '22:00', service: 'Barber Experience' }) });
  const answer = fits(await say('gracias'));
  assert.equal(answer.kind, 'buttons');
  assert.match(answer.text, /10:00 p\. m\./);
  assert.equal((await say(answer.buttons[0].reply.id)).kind, 'list');
  assert.equal(fits(await say(answer.buttons[1].reply.id)).kind, 'human');
});

test('muchos servicios u horas se reparten sin perder ninguno', async () => {
  const many = Array.from({ length: 23 }, (_, index) => ({ id: `s${index}`, name: `Servicio con un nombre larguísimo ${index}`, price: index }));
  const { say } = world({ services: async () => ({ currency: 'USD', services: many }) });
  const seen = new Set();
  let answer = fits(await say('Hola'));
  for (let turn = 0; turn < 4; turn += 1) {
    const rows = answer.sections[0].rows;
    rows.forEach((row) => row.id.startsWith('bt|days|') && seen.add(row.id));
    answer = fits(await say(rows.find((row) => row.id.startsWith('bt|start|')).id));
  }
  assert.equal(seen.size, many.length);
  assert.equal(pageRows([{ id: 'a', title: 'a' }], 9, [], String).length, 1);
});

test('sin servicios o sin cupo no manda una lista vacía', async () => {
  assert.equal(fits(await world({ services: async () => ({ currency: null, services: [] }) }).say('Hola')).kind, 'buttons');
  assert.equal(fits(await world({ slots: async (_ref, date) => ({ date, slots: [] }) }).say(tap.days('exp'))).kind, 'buttons');
});

test('lee el mensaje de WhatsApp y calla ante una reacción', () => {
  const body = (type) => ({
    external_ref: 'bartop:b1', text: 'Hola', sender: '584120000000', event_id: 'wamid.1',
    payload: { entry: [{ changes: [{ value: { contacts: [{ profile: { name: 'Keyver' } }], messages: [{ type }] } }] }] },
  });
  assert.equal(acceptMenu(body('text')).input.name, 'Keyver');
  assert.equal(acceptMenu(body('text')).silent, false);
  assert.equal(acceptMenu(body('reaction')).silent, true);
  assert.equal(acceptMenu({ ...body('text'), payload: '{{trigger_body}}' }).input.name, '');
  assert.throws(() => acceptMenu({}), ChatBookingError);
  assert.equal(readTap('hola'), null);
});

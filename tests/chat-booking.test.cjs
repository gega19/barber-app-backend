const { test } = require('node:test');
const assert = require('node:assert/strict');
const { acceptChatBooking, inboundAccess, slotLabel, slotOutcome } = require('../src/services/chat-booking');

const request = {
  requestId: 'confirm-1',
  barberId: 'reservas',
  serviceId: 'corte',
  phoneDigits: '584121112233',
  date: '2026-12-20',
  time: '16:00',
};

test('un sí repetido devuelve la misma cita y otro cliente no ocupa ese horario', () => {
  assert.equal(slotOutcome(request, null, null), 'create');
  const held = { id: 'cita-1', ...request };
  assert.deepEqual(slotOutcome(request, held, held), { replay: 'cita-1' });
  assert.deepEqual(slotOutcome({ ...request, requestId: 'confirm-2' }, null, held), { replay: 'cita-1' });
  assert.equal(slotOutcome({ ...request, phoneDigits: '584129998877' }, null, held), 'conflict');
  assert.equal(slotOutcome({ ...request, barberId: 'otro' }, held, null), 'conflict');
  assert.equal(slotOutcome({ ...request, serviceId: 'barba' }, held, null), 'conflict');
  assert.equal(slotOutcome({ ...request, date: '2026-12-21' }, held, null), 'conflict');
  assert.equal(slotOutcome({ ...request, serviceId: 'barba' }, null, held), 'conflict');
  assert.equal(slotOutcome(request, held, { ...held, id: 'cita-2' }), 'conflict');
});

test('sin clave de Pulbot solo se abre fuera de producción', () => {
  assert.equal(inboundAccess(undefined, '', false), 'open');
  assert.equal(inboundAccess(undefined, '', true), 'unconfigured');
  assert.equal(inboundAccess('secreto', 'secreto', true), 'open');
  assert.equal(inboundAccess('otra', 'secreto', true), 'rejected');
  assert.equal(inboundAccess(undefined, 'secreto', false), 'rejected');
  assert.equal(inboundAccess('corto', 'secreto', false), 'rejected');
});

test('una confirmación incompleta no llega a reservar', () => {
  const valid = {
    serviceId: 'corte',
    date: '2026-12-20',
    time: '16:00',
    clientName: 'Gabriel',
    clientPhone: '+58 412-111.2233',
    requestId: 'confirm-1',
  };
  assert.equal(acceptChatBooking(valid).ok, true);
  assert.equal(acceptChatBooking(valid).contact.digits, '584121112233');
  assert.equal(acceptChatBooking({ ...valid, clientName: 'G' }).ok, false);
  assert.equal(acceptChatBooking({ ...valid, clientPhone: '12345' }).ok, false);
  assert.equal(acceptChatBooking({ ...valid, clientPhone: '41211abc' }).ok, false);
  assert.equal(acceptChatBooking({ ...valid, date: '2026-13-40' }).ok, false);
  assert.equal(acceptChatBooking({ ...valid, time: '9:00' }).ok, false);
  assert.equal(acceptChatBooking({ ...valid, requestId: 'corta' }).ok, false);
  assert.equal(acceptChatBooking({ ...valid, requestId: 'con espacio' }).ok, false);
});

test('las horas libres se muestran en reloj de 12 horas', () => {
  assert.equal(slotLabel('00:00'), '12:00 a. m.');
  assert.equal(slotLabel('09:30'), '9:30 a. m.');
  assert.equal(slotLabel('12:00'), '12:00 p. m.');
  assert.equal(slotLabel('17:00'), '5:00 p. m.');
  assert.equal(slotLabel('23:45'), '11:45 p. m.');
});

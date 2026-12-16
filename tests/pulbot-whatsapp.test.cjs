const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.DATABASE_URL ||= 'postgresql://test/test';
process.env.JWT_SECRET ||= 'test';
process.env.JWT_REFRESH_SECRET ||= 'test';
process.env.PULBOT_BASE_URL = 'https://pulbot.test/';
process.env.PULBOT_API_KEY = 'key';
process.env.PULBOT_BOOKING_TRIGGER_STATE_ID = 'trigger';
const { activateBookingFlow, deactivateBookingFlow } = require('../src/services/pulbot-whatsapp');

let calls;
let reply;
beforeEach(() => {
  calls = [];
  reply = { ok: true, status: 200, text: async () => '' };
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: JSON.parse(init.body) });
    return reply;
  };
});

test('un WhatsApp nuevo se suma al disparador compartido sin cambiar el canal del flujo', async () => {
  await activateBookingFlow('barbero-2');
  assert.deepEqual(calls, [{
    url: 'https://pulbot.test/api/v1/flows/states/trigger/production-mode/',
    method: 'PATCH',
    body: { enabled: true, connector_id: 'barbero-2' },
  }]);
  assert.ok(calls.every((call) => !call.url.includes('assign-channel')));
});

test('al reemplazar un WhatsApp se saca solo ese conector', async () => {
  await deactivateBookingFlow('barbero-viejo');
  assert.deepEqual(calls[0].body, { enabled: false, connector_id: 'barbero-viejo' });
});

test('si Pulbot rechaza la activación el error no se pierde', async () => {
  reply = { ok: false, status: 422, text: async () => 'No se puede activar LIVE' };
  await assert.rejects(activateBookingFlow('barbero-3'), /422.*No se puede activar LIVE/);
});

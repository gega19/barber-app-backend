const assert = require('node:assert/strict');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:3000/api';
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname), 'Local API required');
const adminPaths = [
  '/users', '/workplaces', '/barbers', '/appointments/admin', '/appointments/admin/pending-payments',
  '/promotions/admin', '/specialties', '/payment-methods/admin', '/stats/dashboard',
  '/stats/appointments-by-month', '/stats/revenue-by-month', '/stats/appointments-by-status',
  '/analytics/stats', '/analytics/events', '/competition/periods', '/campaigns',
  '/admin/app/versions', '/legal/admin/documents',
];
async function login(email, password) {
  const response = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, body.message);
  return { token: body.data.accessToken || body.data.token, refreshToken: body.data.refreshToken, role: body.data.user.role };
}
async function status(path, session) {
  return (await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${session.token}` } })).status;
}
async function logout(session) {
  if (!session) return;
  await fetch(`${base}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` }, body: JSON.stringify({ refreshToken: session.refreshToken }) });
}
(async () => {
  let admin, client;
  try {
    admin = await login('admin@bartop.local', 'BartopLocal123!');
    assert.equal(admin.role, 'ADMIN');
    for (const path of adminPaths) assert.equal(await status(path, admin), 200, `Administrator: ${path}`);
    client = await login('cliente1@test.com', '123456');
    assert.equal(client.role, 'CLIENT');
    for (const path of ['/users', '/workplaces', '/my-workplace/barbers', '/appointments/admin', '/promotions/admin']) {
      assert.equal(await status(path, client), 403, `Client must remain restricted: ${path}`);
    }
    assert.equal(await status('/stats/dashboard', client), 200);
    console.log('18 administrative sections respond successfully; 6 client permission checks passed.');
  } finally {
    await logout(admin); await logout(client);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });

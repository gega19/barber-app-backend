// Creates a dedicated development account only in a local PostgreSQL database.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const url = new URL(process.env.DATABASE_URL);
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'This script only accepts a local database');
assert(process.env.NODE_ENV !== 'production', 'This script cannot run in production');
const db = new PrismaClient();
const email = 'admin@bartop.local';
(async () => {
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    assert.equal(existing.role, 'ADMIN', 'Existing account has another role; it will not be elevated');
    console.log('Local administrator already exists; its password was not changed.');
    return;
  }
  await db.user.create({ data: {
    email, name: 'Administrador local', role: 'ADMIN',
    password: await bcrypt.hash('BartopLocal123!', 10),
  } });
  console.log('Created local administrator admin@bartop.local');
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());

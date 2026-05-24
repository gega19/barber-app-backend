import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const LATAM_COUNTRIES = [
  { code: 'VE', name: 'Venezuela',            timezone: 'America/Caracas',               phonePrefix: '+58',  currency: 'USD', currencySymbol: '$' },
  { code: 'CO', name: 'Colombia',             timezone: 'America/Bogota',                phonePrefix: '+57',  currency: 'COP', currencySymbol: 'COP$' },
  { code: 'MX', name: 'México',               timezone: 'America/Mexico_City',           phonePrefix: '+52',  currency: 'MXN', currencySymbol: 'MX$' },
  { code: 'AR', name: 'Argentina',            timezone: 'America/Argentina/Buenos_Aires', phonePrefix: '+54',  currency: 'ARS', currencySymbol: 'AR$' },
  { code: 'PE', name: 'Perú',                 timezone: 'America/Lima',                  phonePrefix: '+51',  currency: 'PEN', currencySymbol: 'S/' },
  { code: 'CL', name: 'Chile',                timezone: 'America/Santiago',              phonePrefix: '+56',  currency: 'CLP', currencySymbol: 'CL$' },
  { code: 'EC', name: 'Ecuador',              timezone: 'America/Guayaquil',             phonePrefix: '+593', currency: 'USD', currencySymbol: '$' },
  { code: 'BO', name: 'Bolivia',              timezone: 'America/La_Paz',               phonePrefix: '+591', currency: 'BOB', currencySymbol: 'Bs.' },
  { code: 'UY', name: 'Uruguay',              timezone: 'America/Montevideo',            phonePrefix: '+598', currency: 'UYU', currencySymbol: '$U' },
  { code: 'PY', name: 'Paraguay',             timezone: 'America/Asuncion',             phonePrefix: '+595', currency: 'PYG', currencySymbol: '₲' },
  { code: 'CR', name: 'Costa Rica',           timezone: 'America/Costa_Rica',           phonePrefix: '+506', currency: 'CRC', currencySymbol: '₡' },
  { code: 'PA', name: 'Panamá',               timezone: 'America/Panama',               phonePrefix: '+507', currency: 'USD', currencySymbol: '$' },
  { code: 'HN', name: 'Honduras',             timezone: 'America/Tegucigalpa',          phonePrefix: '+504', currency: 'HNL', currencySymbol: 'L' },
  { code: 'GT', name: 'Guatemala',            timezone: 'America/Guatemala',            phonePrefix: '+502', currency: 'GTQ', currencySymbol: 'Q' },
  { code: 'DO', name: 'República Dominicana', timezone: 'America/Santo_Domingo',        phonePrefix: '+1',   currency: 'DOP', currencySymbol: 'RD$' },
  { code: 'SV', name: 'El Salvador',          timezone: 'America/El_Salvador',          phonePrefix: '+503', currency: 'USD', currencySymbol: '$' },
  { code: 'NI', name: 'Nicaragua',            timezone: 'America/Managua',              phonePrefix: '+505', currency: 'NIO', currencySymbol: 'C$' },
  { code: 'CU', name: 'Cuba',                 timezone: 'America/Havana',               phonePrefix: '+53',  currency: 'CUP', currencySymbol: '₱' },
  { code: 'PR', name: 'Puerto Rico',          timezone: 'America/Puerto_Rico',          phonePrefix: '+1',   currency: 'USD', currencySymbol: '$' },
  { code: 'BR', name: 'Brasil',               timezone: 'America/Sao_Paulo',            phonePrefix: '+55',  currency: 'BRL', currencySymbol: 'R$' },
];

async function main() {
  console.log('🌎 Seeding LATAM countries...');

  for (const country of LATAM_COUNTRIES) {
    await prisma.countryConfig.upsert({
      where: { code: country.code },
      update: {
        name: country.name,
        timezone: country.timezone,
        phonePrefix: country.phonePrefix,
        currency: country.currency,
        currencySymbol: country.currencySymbol,
        isActive: true,
      },
      create: country,
    });
    console.log(`  ✅ ${country.code} - ${country.name} (${country.timezone})`);
  }

  // Asignar VE a todos los barberos que no tengan país
  const updatedBarbers = await prisma.barber.updateMany({
    where: { country: null },
    data: { country: 'VE' },
  });
  console.log(`\n✅ Barberos sin país asignados a VE: ${updatedBarbers.count}`);

  // Asignar VE a todas las barberías que no tengan país
  const updatedWorkplaces = await prisma.workplace.updateMany({
    where: { country: null },
    data: { country: 'VE' },
  });
  console.log(`✅ Barberías sin país asignadas a VE: ${updatedWorkplaces.count}`);

  console.log('\n🎉 Seed de países completado.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

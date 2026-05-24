/**
 * Barberos de prueba en varios países (ISO2), con horarios y servicios distintos.
 * Uso: npx ts-node prisma/seed-multicountry-barbers.ts
 * Recomendado antes: npx ts-node prisma/seed-countries.ts (o este script rellena CountryConfig mínimo).
 *
 * Login barberos: email del log, contraseña 123456
 */
import { PrismaClient, UserRole } from '@prisma/client';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const PASSWORD_PLAIN = '123456';

/** Países usados por el seed (deben existir en CountryConfig para TZ en citas/reminders). */
const COUNTRY_SEEDS = [
  { code: 'VE', name: 'Venezuela', timezone: 'America/Caracas', phonePrefix: '+58', currency: 'USD', currencySymbol: '$' },
  { code: 'CO', name: 'Colombia', timezone: 'America/Bogota', phonePrefix: '+57', currency: 'COP', currencySymbol: 'COP$' },
  { code: 'MX', name: 'México', timezone: 'America/Mexico_City', phonePrefix: '+52', currency: 'MXN', currencySymbol: 'MX$' },
  { code: 'AR', name: 'Argentina', timezone: 'America/Argentina/Buenos_Aires', phonePrefix: '+54', currency: 'ARS', currencySymbol: 'AR$' },
  { code: 'PE', name: 'Perú', timezone: 'America/Lima', phonePrefix: '+51', currency: 'PEN', currencySymbol: 'S/' },
  { code: 'BR', name: 'Brasil', timezone: 'America/Sao_Paulo', phonePrefix: '+55', currency: 'BRL', currencySymbol: 'R$' },
] as const;

const SPECIALTIES = [
  { name: 'Fade', description: 'Cortes fade' },
  { name: 'Classic Cuts', description: 'Cortes clásicos' },
  { name: 'Beard Styling', description: 'Barba' },
  { name: 'Modern Styles', description: 'Estilos modernos' },
] as const;

type Avail = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isAvailable?: boolean;
  breakStart?: string | null;
  breakEnd?: string | null;
};

type BarberSeed = {
  email: string;
  name: string;
  slugSuffix: string;
  specialtyName: (typeof SPECIALTIES)[number]['name'];
  city: string;
  /** Desplazamiento leve sobre el punto central (mapa / nearby) */
  latJitter: number;
  lngJitter: number;
  bio: string;
  services: { name: string; price: number; description?: string }[];
  availability: Avail[];
};

type WorkplaceSeed = {
  country: (typeof COUNTRY_SEEDS)[number]['code'];
  name: string;
  city: string;
  address: string;
  latitude: number;
  longitude: number;
  description: string;
  barbers: BarberSeed[];
};

/** Puntos aproximados por país (capital / ciudad grande). */
const HUB = {
  VE: { city: 'Caracas', lat: 10.4806, lng: -66.9036 },
  CO: { city: 'Bogotá', lat: 4.711, lng: -74.0721 },
  MX: { city: 'Ciudad de México', lat: 19.4326, lng: -99.1332 },
  AR: { city: 'Buenos Aires', lat: -34.6037, lng: -58.3816 },
  PE: { city: 'Lima', lat: -12.0464, lng: -77.0428 },
  BR: { city: 'São Paulo', lat: -23.5505, lng: -46.6333 },
} as const;

type HubCode = keyof typeof HUB;

function workplaceForCountry(code: HubCode, idx: number): WorkplaceSeed {
  const hub = HUB[code];
  const baseName = `[Seed MC] ${hub.city} ${code} #${idx}`;

  const servicePool: Record<HubCode, { name: string; price: number; description?: string }[]> = {
    VE: [
      { name: 'Corte clásico', price: 12, description: '45 min' },
      { name: 'Fade bajo', price: 18, description: '50 min' },
      { name: 'Corte + barba', price: 22, description: '70 min' },
      { name: 'Black mask', price: 8, description: '15 min' },
    ],
    CO: [
      { name: 'Corte premium', price: 45000, description: 'COP — 40 min' },
      { name: 'Degradado', price: 55000, description: 'COP — 55 min' },
      { name: 'Barba diseño', price: 25000, description: 'COP — 30 min' },
      { name: 'Combo full', price: 75000, description: 'COP — 90 min' },
    ],
    MX: [
      { name: 'Corte tradicional', price: 150, description: 'MXN' },
      { name: 'Fade mid', price: 200, description: 'MXN' },
      { name: 'Perfilado', price: 80, description: 'MXN' },
      { name: 'Hot towel shave', price: 180, description: 'MXN' },
    ],
    AR: [
      { name: 'Corte + styling', price: 8500, description: 'ARS' },
      { name: 'Fade', price: 9500, description: 'ARS' },
      { name: 'Afeitado clásico', price: 6000, description: 'ARS' },
    ],
    PE: [
      { name: 'Corte ejecutivo', price: 35, description: 'PEN' },
      { name: 'Fade skin', price: 45, description: 'PEN' },
      { name: 'Barba completa', price: 25, description: 'PEN' },
      { name: 'Cejas', price: 15, description: 'PEN' },
    ],
    BR: [
      { name: 'Corte social', price: 45, description: 'BRL' },
      { name: 'Navalhado', price: 60, description: 'BRL' },
      { name: 'Barba + navalha', price: 55, description: 'BRL' },
      { name: 'Platinado mechas', price: 120, description: 'BRL — consultar' },
    ],
  };

  const s1 = servicePool[code];
  const s2 = [...s1].reverse();

  // Horarios distintos por barbero dentro del mismo país
  const earlyWeek: Avail[] = [1, 2, 3, 4, 5].map((d) => ({
    dayOfWeek: d,
    startTime: '07:30',
    endTime: '14:00',
    isAvailable: true,
  }));

  const lateWeekPlusSat: Avail[] = [
    ...[1, 2, 3, 4, 5].map((d) => ({
      dayOfWeek: d,
      startTime: '15:00',
      endTime: '21:00',
      isAvailable: true,
    })),
    { dayOfWeek: 6, startTime: '09:00', endTime: '15:00', isAvailable: true },
  ];

  const standardLunch: Avail[] = [1, 2, 3, 4, 5].map((d) => ({
    dayOfWeek: d,
    startTime: '09:00',
    endTime: '19:00',
    isAvailable: true,
    breakStart: '13:00',
    breakEnd: '14:30',
  }));

  const weekendHeavy: Avail[] = [
    ...[3, 4, 5].map((d) => ({
      dayOfWeek: d,
      startTime: '10:00',
      endTime: '20:00',
      isAvailable: true,
      breakStart: '14:00',
      breakEnd: '15:00',
    })),
    { dayOfWeek: 6, startTime: '09:00', endTime: '18:00', isAvailable: true },
    { dayOfWeek: 0, startTime: '10:00', endTime: '14:00', isAvailable: true },
  ];

  const b1Avail = idx % 2 === 0 ? earlyWeek : standardLunch;
  const b2Avail = idx % 2 === 0 ? lateWeekPlusSat : weekendHeavy;

  return {
    country: code,
    name: baseName,
    city: hub.city,
    address: `Seed multicountry — ${hub.city}`,
    latitude: hub.lat + (idx - 1) * 0.008,
    longitude: hub.lng + (idx - 1) * 0.008,
    description: `Barbería de prueba ${code} (${hub.city}) para filtro por país y TZ.`,
    barbers: [
      {
        email: `seed.mc.${code.toLowerCase()}.b1.${idx}@example.com`,
        name: `Barbero Seed ${code} A${idx}`,
        slugSuffix: `${code.toLowerCase()}-a-${idx}`,
        specialtyName: 'Fade',
        city: hub.city,
        latJitter: 0.002,
        lngJitter: -0.002,
        bio: `Especialidad fade y degradados — ${hub.city}.`,
        services: b1Avail === earlyWeek ? s1.slice(0, 3) : s1,
        availability: b1Avail,
      },
      {
        email: `seed.mc.${code.toLowerCase()}.b2.${idx}@example.com`,
        name: `Barbero Seed ${code} B${idx}`,
        slugSuffix: `${code.toLowerCase()}-b-${idx}`,
        specialtyName: 'Beard Styling',
        city: hub.city,
        latJitter: -0.002,
        lngJitter: 0.003,
        bio: `Barba y combos — zona ${hub.city}.`,
        services: b2Avail === weekendHeavy ? s2 : s2.slice(0, Math.max(2, s2.length - 1)),
        availability: b2Avail,
      },
    ],
  };
}

const WORKPLACES: WorkplaceSeed[] = (Object.keys(HUB) as HubCode[]).map((c, i) =>
  workplaceForCountry(c, i + 1),
);

async function ensureCountryConfigs() {
  for (const c of COUNTRY_SEEDS) {
    await prisma.countryConfig.upsert({
      where: { code: c.code },
      update: {
        name: c.name,
        timezone: c.timezone,
        phonePrefix: c.phonePrefix,
        currency: c.currency,
        currencySymbol: c.currencySymbol,
        isActive: true,
      },
      create: { ...c, isActive: true },
    });
  }
}

async function ensureSpecialties() {
  const map = new Map<string, string>();
  for (const s of SPECIALTIES) {
    const row = await prisma.specialty.upsert({
      where: { name: s.name },
      update: {},
      create: { name: s.name, description: s.description },
    });
    map.set(s.name, row.id);
  }
  return map;
}

const PRICE_CC: Record<HubCode, string> = {
  VE: 'USD',
  CO: 'COP',
  MX: 'MXN',
  AR: 'ARS',
  PE: 'PEN',
  BR: 'BRL',
};

/** Moneda + métodos de pago por plantilla país (tras migración barber_currency_payment_options). */
async function syncBarberFinancialForSeed(email: string, countryCode: HubCode) {
  const setup = (await import('../src/services/barber-payment-setup.service')).default;
  await setup.ensurePaymentCatalogSeeded();
  const barber = await prisma.barber.findUnique({ where: { email } });
  if (!barber) return;
  await prisma.barber.update({
    where: { id: barber.id },
    data: { country: countryCode, priceCurrencyCode: PRICE_CC[countryCode] },
  });
  await prisma.barberPaymentOption.deleteMany({ where: { barberId: barber.id } });
  await setup.assignDefaultPaymentOptionsToBarber(barber.id, countryCode);
}

async function upsertBarberBundle(
  passwordHash: string,
  workplaceId: string,
  country: string,
  baseLat: number,
  baseLng: number,
  specMap: Map<string, string>,
  b: BarberSeed,
) {
  await prisma.user.upsert({
    where: { email: b.email },
    update: {
      name: b.name,
      workplaceId,
      role: UserRole.BARBER,
    },
    create: {
      email: b.email,
      name: b.name,
      password: passwordHash,
      role: UserRole.BARBER,
      workplaceId,
      country,
      avatarSeed: `seed-mc-${b.slugSuffix}`,
    },
  });

  const specialtyId = specMap.get(b.specialtyName);
  if (!specialtyId) throw new Error(`Missing specialty: ${b.specialtyName}`);

  const hub = HUB[country as keyof typeof HUB];
  const lat = (hub?.lat ?? 0) + b.latJitter;
  const lng = (hub?.lng ?? 0) + b.lngJitter;

  const barberRow = await prisma.barber.findUnique({ where: { email: b.email } });

  const common = {
    name: b.name,
    email: b.email,
    slug: `seed-mc-${b.slugSuffix}`,
    specialty: b.specialtyName,
    specialtyId,
    experienceYears: 4 + (b.slugSuffix.length % 8),
    location: b.city,
    latitude: lat,
    longitude: lng,
    image: `https://i.pravatar.cc/300?u=${encodeURIComponent(b.email)}`,
    rating: 4.2,
    reviews: 12,
    workplaceId,
    country,
    bio: b.bio,
  };

  if (!barberRow) {
    await prisma.barber.create({
      data: {
        ...common,
        services: {
          create: b.services.map((s) => ({
            name: s.name,
            price: s.price,
            description: s.description ?? null,
          })),
        },
        availability: {
          createMany: {
            data: b.availability.map((a) => ({
              dayOfWeek: a.dayOfWeek,
              startTime: a.startTime,
              endTime: a.endTime,
              isAvailable: a.isAvailable ?? true,
              breakStart: a.breakStart ?? null,
              breakEnd: a.breakEnd ?? null,
            })),
          },
        },
      },
    });
  } else {
    await prisma.service.deleteMany({ where: { barberId: barberRow.id } });
    await prisma.barberAvailability.deleteMany({ where: { barberId: barberRow.id } });
    await prisma.barber.update({
      where: { id: barberRow.id },
      data: {
        ...common,
        services: {
          create: b.services.map((s) => ({
            name: s.name,
            price: s.price,
            description: s.description ?? null,
          })),
        },
        availability: {
          createMany: {
            data: b.availability.map((a) => ({
              dayOfWeek: a.dayOfWeek,
              startTime: a.startTime,
              endTime: a.endTime,
              isAvailable: a.isAvailable ?? true,
              breakStart: a.breakStart ?? null,
              breakEnd: a.breakEnd ?? null,
            })),
          },
        },
      },
    });
  }

  await syncBarberFinancialForSeed(b.email, country as HubCode);
}

async function main() {
  console.log('🌎 Seed multicountry barbers — inicio\n');
  const passwordHash = await bcrypt.hash(PASSWORD_PLAIN, 10);

  await ensureCountryConfigs();
  console.log('✅ CountryConfig (6 países)\n');

  const specMap = await ensureSpecialties();
  console.log('✅ Specialties\n');

  for (const wp of WORKPLACES) {
    const workplace = await prisma.workplace.upsert({
      where: { name: wp.name },
      update: {
        country: wp.country,
        city: wp.city,
        address: wp.address,
        latitude: wp.latitude,
        longitude: wp.longitude,
        description: wp.description,
      },
      create: {
        name: wp.name,
        country: wp.country,
        city: wp.city,
        address: wp.address,
        latitude: wp.latitude,
        longitude: wp.longitude,
        description: wp.description,
        rating: 4.5,
        reviews: 20,
        image: `https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&q=80&w=1000&sig=${wp.country}`,
      },
    });

    for (const b of wp.barbers) {
      await upsertBarberBundle(passwordHash, workplace.id, wp.country, wp.latitude, wp.longitude, specMap, b);
      console.log(`  ✂️ ${b.email} — ${wp.country} — ${b.services.length} servicios, ${b.availability.length} días`);
    }
    console.log(`🏢 ${wp.name}\n`);
  }

  console.log('✨ Listo. Contraseña de todos los barberos seed: ' + PASSWORD_PLAIN);
  console.log('   Filtra en la app por país (VE, CO, MX, AR, PE, BR) y revisa horarios en la agenda del barbero.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

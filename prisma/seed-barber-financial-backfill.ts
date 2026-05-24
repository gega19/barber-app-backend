/**
 * Tras migración: catálogo monedas/plantillas + moneda por país + opciones de pago por defecto para cada barbero.
 * Uso: npx ts-node prisma/seed-barber-financial-backfill.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const setup = (await import('../src/services/barber-payment-setup.service')).default;
  await setup.ensurePaymentCatalogSeeded();

  const barbers = await prisma.barber.findMany({
    select: { id: true, country: true },
  });

  for (const b of barbers) {
    const country = (b.country ?? 'VE').toUpperCase();
    await setup.assignDefaultPriceCurrencyIfMissing(b.id, country);
    await setup.assignDefaultPaymentOptionsToBarber(b.id, country);
  }

  console.log(`✅ Barber financial backfill: ${barbers.length} barberos`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

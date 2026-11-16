import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

/** Completa únicamente las cuentas del seed local sin rehacer perfiles ni pagos existentes. */
export async function seedDevPayments(db: PrismaClient) {
  const host = new URL(process.env.DATABASE_URL ?? '').hostname;
  if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    throw new Error('Los pagos de demostración solo se pueden crear en una base local.');
  }
  const barbers = await db.barber.findMany({ where: { email: { in: Array.from({ length: 15 }, (_, i) => `barbero${i + 1}@barber.com`) } } });
  let created = 0;
  await db.supportedCurrency.upsert({ where: { code: 'USD' }, update: {}, create: { code: 'USD', symbol: '$', name: 'Dólar estadounidense', decimals: 2 } });
  for (const barber of barbers) {
    created += await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "barbers" WHERE "id" = ${barber.id} FOR UPDATE`;
      if (!barber.priceCurrencyCode) await tx.barber.update({ where: { id: barber.id }, data: { priceCurrencyCode: 'USD' } });
      // También respetamos las opciones deshabilitadas deliberadamente.
      if (await tx.barberPaymentOption.count({ where: { barberId: barber.id } })) return 0;
      const definitions = [
        { key: 'CASH', label: 'Efectivo', icon: '💵' },
        { key: 'BANK_TRANSFER', label: 'Transferencia bancaria', icon: '🏦' },
        ...((barber.country ?? 'VE') === 'VE' ? [{ key: 'PAGO_MOVIL_VE', label: 'Pago móvil', icon: '📱' }] : []),
      ];
      for (const [sortOrder, item] of definitions.entries()) {
        const template = await tx.paymentMethodTemplate.upsert({ where: { key: item.key }, update: {}, create: { key: item.key, defaultLabel: item.label, defaultIcon: item.icon, sortOrder } });
        await tx.paymentMethodTemplateCountry.upsert({ where: { templateId_countryCode: { templateId: template.id, countryCode: barber.country ?? 'VE' } }, update: {}, create: { templateId: template.id, countryCode: barber.country ?? 'VE' } });
        await tx.barberPaymentOption.create({ data: { barberId: barber.id, templateId: template.id, kind: 'TEMPLATE', label: item.label, icon: item.icon, sortOrder, isEnabled: true,
          instructions: { description: item.key === 'CASH' ? 'Pago en el local al finalizar el servicio.' : 'Método de demostración. Confirma los datos de pago con el barbero; no hay cuentas bancarias de prueba.' } } });
      }
      return definitions.length;
    });
  }
  console.log(`Pagos de desarrollo: ${barbers.length} barberos revisados, ${created} opciones creadas.`);
  return created;
}

if (require.main === module) {
  const db = new PrismaClient();
  seedDevPayments(db).catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
}

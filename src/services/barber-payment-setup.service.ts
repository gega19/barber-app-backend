import prisma from '../config/prisma';
import { BarberPaymentOptionKind } from '@prisma/client';

type SupportedCurrencySeed = {
  code: string;
  symbol: string;
  name: string;
  decimals: number;
};

const SUPPORTED_CURRENCIES: SupportedCurrencySeed[] = [
  { code: 'USD', symbol: '$', name: 'Dólar estadounidense', decimals: 2 },
  { code: 'VES', symbol: 'Bs.', name: 'Bolívar venezolano', decimals: 2 },
  { code: 'COP', symbol: 'COP$', name: 'Peso colombiano', decimals: 0 },
  { code: 'MXN', symbol: 'MX$', name: 'Peso mexicano', decimals: 2 },
  { code: 'ARS', symbol: 'AR$', name: 'Peso argentino', decimals: 0 },
  { code: 'PEN', symbol: 'S/', name: 'Sol peruano', decimals: 2 },
  { code: 'BRL', symbol: 'R$', name: 'Real brasileño', decimals: 2 },
  { code: 'CLP', symbol: 'CL$', name: 'Peso chileno', decimals: 0 },
  { code: 'EUR', symbol: '€', name: 'Euro', decimals: 2 },
];

/** Plantillas: key estable; país en template_countries */
const TEMPLATE_DEFS: {
  key: string;
  defaultLabel: string;
  defaultIcon: string | null;
  category: string | null;
  sortOrder: number;
  countries: string[];
}[] = [
  { key: 'CASH', defaultLabel: 'Efectivo', defaultIcon: '💵', category: 'CASH', sortOrder: 10, countries: ['VE', 'CO', 'MX', 'AR', 'PE', 'BR', 'CL', 'EC', 'BO', 'UY', 'PY', 'CR', 'PA', 'HN', 'GT', 'DO', 'SV', 'NI', 'CU', 'PR'] },
  { key: 'BANK_TRANSFER', defaultLabel: 'Transferencia bancaria', defaultIcon: '🏦', category: 'TRANSFER', sortOrder: 20, countries: ['VE', 'CO', 'MX', 'AR', 'PE', 'BR', 'CL', 'EC', 'BO', 'UY', 'PY', 'CR', 'PA', 'HN', 'GT', 'DO', 'SV', 'NI', 'CU', 'PR'] },
  { key: 'CARD', defaultLabel: 'Tarjeta', defaultIcon: '💳', category: 'CARD', sortOrder: 25, countries: ['VE', 'CO', 'MX', 'AR', 'PE', 'BR', 'CL', 'EC', 'BO', 'UY', 'PY', 'CR', 'PA', 'HN', 'GT', 'DO', 'SV', 'NI', 'CU', 'PR'] },
  { key: 'PAGO_MOVIL_VE', defaultLabel: 'Pago móvil', defaultIcon: '📱', category: 'PAGO_MOVIL', sortOrder: 30, countries: ['VE'] },
  { key: 'NEQUI', defaultLabel: 'Nequi', defaultIcon: '🟣', category: 'WALLET', sortOrder: 30, countries: ['CO'] },
  { key: 'DAVIPLATA', defaultLabel: 'DaviPlata', defaultIcon: '🔵', category: 'WALLET', sortOrder: 31, countries: ['CO'] },
  { key: 'SPEI_MX', defaultLabel: 'SPEI / transferencia', defaultIcon: '🏦', category: 'TRANSFER', sortOrder: 30, countries: ['MX'] },
  { key: 'OXXO_MX', defaultLabel: 'Pago en OXXO', defaultIcon: '🟠', category: 'CASH_AGENT', sortOrder: 40, countries: ['MX'] },
  { key: 'MERCADOPAGO_AR', defaultLabel: 'Mercado Pago', defaultIcon: '💠', category: 'WALLET', sortOrder: 30, countries: ['AR'] },
  { key: 'YAPE_PE', defaultLabel: 'Yape', defaultIcon: '🟣', category: 'WALLET', sortOrder: 30, countries: ['PE'] },
  { key: 'PLIN_PE', defaultLabel: 'Plin', defaultIcon: '🔵', category: 'WALLET', sortOrder: 31, countries: ['PE'] },
  { key: 'PIX_BR', defaultLabel: 'PIX', defaultIcon: '🔲', category: 'PIX', sortOrder: 30, countries: ['BR'] },
  { key: 'MIXED', defaultLabel: 'Mixto', defaultIcon: '🧩', category: 'MIXED', sortOrder: 90, countries: ['VE', 'CO', 'MX', 'AR', 'PE', 'BR', 'CL', 'EC', 'BO', 'UY', 'PY', 'CR', 'PA', 'HN', 'GT', 'DO', 'SV', 'NI', 'CU', 'PR'] },
  { key: 'OTHER', defaultLabel: 'Otro', defaultIcon: '➕', category: 'OTHER', sortOrder: 95, countries: ['VE', 'CO', 'MX', 'AR', 'PE', 'BR', 'CL', 'EC', 'BO', 'UY', 'PY', 'CR', 'PA', 'HN', 'GT', 'DO', 'SV', 'NI', 'CU', 'PR'] },
];

async function ensureSupportedCurrencies(): Promise<void> {
  for (const row of SUPPORTED_CURRENCIES) {
    await prisma.supportedCurrency.upsert({
      where: { code: row.code },
      update: { symbol: row.symbol, name: row.name, decimals: row.decimals, isActive: true },
      create: { ...row, isActive: true },
    });
  }
}

async function ensurePaymentTemplates(): Promise<void> {
  for (const t of TEMPLATE_DEFS) {
    const template = await prisma.paymentMethodTemplate.upsert({
      where: { key: t.key },
      update: {
        defaultLabel: t.defaultLabel,
        defaultIcon: t.defaultIcon,
        category: t.category,
        sortOrder: t.sortOrder,
      },
      create: {
        key: t.key,
        defaultLabel: t.defaultLabel,
        defaultIcon: t.defaultIcon,
        category: t.category,
        sortOrder: t.sortOrder,
      },
    });
    for (const countryCode of t.countries) {
      await prisma.paymentMethodTemplateCountry.upsert({
        where: {
          templateId_countryCode: { templateId: template.id, countryCode },
        },
        update: {},
        create: { templateId: template.id, countryCode },
      });
    }
  }
}

/**
 * Moneda por defecto del barbero según país (tabla country_configs).
 */
async function defaultCurrencyCodeForCountry(countryCode: string): Promise<string> {
  const cc = await prisma.countryConfig.findUnique({
    where: { code: countryCode.toUpperCase() },
    select: { currency: true },
  });
  const cur = (cc?.currency ?? 'USD').toUpperCase();
  const exists = await prisma.supportedCurrency.findUnique({ where: { code: cur } });
  return exists ? cur : 'USD';
}

/**
 * Crea opciones de pago por defecto para un barbero nuevo (plantillas del país).
 * Idempotente si ya hay filas habilitadas (no duplica).
 */
export async function assignDefaultPaymentOptionsToBarber(
  barberId: string,
  countryCode: string,
): Promise<void> {
  await ensureSupportedCurrencies();
  await ensurePaymentTemplates();

  const country = countryCode.toUpperCase();
  const existing = await prisma.barberPaymentOption.count({
    where: { barberId, isEnabled: true },
  });
  if (existing > 0) return;

  const links = await prisma.paymentMethodTemplateCountry.findMany({
    where: { countryCode: country },
    include: { template: true },
    orderBy: { template: { sortOrder: 'asc' } },
  });

  let order = 0;
  for (const link of links) {
    const tpl = link.template;
    await prisma.barberPaymentOption.create({
      data: {
        barberId,
        kind: BarberPaymentOptionKind.TEMPLATE,
        templateId: tpl.id,
        label: tpl.defaultLabel,
        icon: tpl.defaultIcon,
        sortOrder: order++,
        isEnabled: true,
      },
    });
  }
}

/**
 * Asigna moneda de precios si aún no tiene (según país del barbero).
 */
export async function assignDefaultPriceCurrencyIfMissing(
  barberId: string,
  countryCode: string,
): Promise<void> {
  await ensureSupportedCurrencies();
  const barber = await prisma.barber.findUnique({
    where: { id: barberId },
    select: { priceCurrencyCode: true },
  });
  if (barber?.priceCurrencyCode) return;
  const code = await defaultCurrencyCodeForCountry(countryCode);
  await prisma.barber.update({
    where: { id: barberId },
    data: { priceCurrencyCode: code },
  });
}

export async function ensurePaymentCatalogSeeded(): Promise<void> {
  await ensureSupportedCurrencies();
  await ensurePaymentTemplates();
}

export default {
  assignDefaultPaymentOptionsToBarber,
  assignDefaultPriceCurrencyIfMissing,
  ensurePaymentCatalogSeeded,
};

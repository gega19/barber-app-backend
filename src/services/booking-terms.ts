export type CollectionMode = 'none' | 'deposit' | 'full';

export function money(value: number) {
  return Math.round(value * 100) / 100;
}

/** Mirrors the apps: a fixed amount wins over a percentage, and the total never drops below zero. */
export function priceBooking(base: number, promotion: { discount: number | null; discountAmount: number | null } | null) {
  const raw = promotion?.discountAmount ?? base * (promotion?.discount ?? 0) / 100;
  const discountAmount = money(Math.min(Math.max(raw, 0), base));
  return { basePrice: money(base), discountAmount, totalPrice: money(base - discountAmount) };
}

export function collectionOf(row: {
  collectionMode: string;
  depositPercent: number | null;
  holdMinutes: number;
} | null) {
  const mode: CollectionMode = row?.collectionMode === 'deposit' || row?.collectionMode === 'full'
    ? row.collectionMode
    : 'none';
  return {
    mode,
    percent: row?.depositPercent ?? null,
    holdMinutes: row?.holdMinutes ?? 15,
  };
}

function wholeNumber(value: unknown) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  return null;
}

export function acceptCollection(input: { mode: unknown; percent: unknown; holdMinutes: unknown }) {
  if (input.mode !== 'none' && input.mode !== 'deposit' && input.mode !== 'full') {
    return { ok: false as const, status: 400, message: 'Elige si cobras anticipo, el total o nada por adelantado.' };
  }
  const mode = input.mode;
  let percent: number | null = null;
  if (mode === 'deposit') {
    percent = wholeNumber(input.percent);
    if (percent == null || percent < 1 || percent > 99) {
      return { ok: false as const, status: 400, message: 'El anticipo tiene que ser un porcentaje del 1 al 99.' };
    }
  }
  let holdMinutes = 15;
  if (mode !== 'none') {
    holdMinutes = input.holdMinutes == null ? 15 : wholeNumber(input.holdMinutes) ?? Number.NaN;
    if (!Number.isInteger(holdMinutes) || holdMinutes < 5 || holdMinutes > 180) {
      return { ok: false as const, status: 400, message: 'El cupo se puede reservar entre 5 y 180 minutos.' };
    }
  }
  return { ok: true as const, mode, percent, holdMinutes };
}

export function quoteCollection(price: number, mode: CollectionMode, percent: number | null) {
  if (mode === 'deposit' && (percent == null || percent < 1 || percent > 99)) {
    return { ok: false as const, message: 'Define el porcentaje del anticipo antes de reservar.' };
  }
  if (mode === 'none') return { ok: true as const, required: 0, balance: money(price), holds: false };
  const required = mode === 'full' ? money(price) : money(price * (percent as number) / 100);
  if (required <= 0) {
    return { ok: false as const, message: 'Este servicio no tiene un importe que cobrar por adelantado.' };
  }
  return { ok: true as const, required, balance: money(price - required), holds: true };
}

export function amountDue(row: {
  paymentStatus: string | null;
  requiredAmount: number | null;
  balanceDue: number | null;
  agreedPrice: number | null;
  servicePrice: number | null;
}) {
  if (row.paymentStatus === 'PARTIAL') return row.balanceDue;
  if (row.requiredAmount != null && row.requiredAmount > 0) return row.requiredAmount;
  return row.agreedPrice ?? row.servicePrice;
}

export function balanceAfter(stillOwed: number, paid: number) {
  const balance = money(stillOwed - paid);
  return { balance, paymentStatus: balance === 0 ? 'VERIFIED' as const : 'PARTIAL' as const };
}

export function holdIsDue(row: {
  holdUntil: Date | null;
  status: string;
  paymentStatus: string | null;
}, now: Date) {
  return Boolean(row.holdUntil && row.holdUntil <= now && row.status === 'PENDING' && row.paymentStatus === 'PENDING');
}

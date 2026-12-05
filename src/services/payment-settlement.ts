export type Payable = {
  found: boolean;
  status: string;
  paymentStatus: string | null;
  amount: number | null;
  currency: string | null;
  paymentsActive: boolean;
};

export function settleDecision(payable: Payable, paid: { amount: number; currency: string }) {
  if (!payable.found) return { outcome: 'review' as const, reason: 'No hay una cita con ese identificador.' };
  if (payable.status === 'CANCELLED') return { outcome: 'review' as const, reason: 'La cita está cancelada.' };
  if (!payable.paymentsActive) return { outcome: 'review' as const, reason: 'La verificación automática no está activa para este barbero.' };
  if (payable.paymentStatus === 'NOT_REQUIRED') return { outcome: 'review' as const, reason: 'Esta cita no espera un pago.' };
  if (payable.paymentStatus === 'VERIFIED') return { outcome: 'review' as const, reason: 'Esta cita ya tiene un pago verificado.' };
  if (payable.amount == null || !Number.isFinite(payable.amount)) {
    return { outcome: 'review' as const, reason: 'La cita no tiene un importe acordado.' };
  }
  if (payable.currency && payable.currency !== paid.currency) {
    return { outcome: 'review' as const, reason: 'La moneda no coincide.' };
  }
  if (Math.round(payable.amount * 100) !== Math.round(paid.amount * 100)) {
    return { outcome: 'review' as const, reason: 'El importe no coincide.' };
  }
  return { outcome: 'applied' as const, reason: null };
}

export function statusAfterPayment(current: string, verified: boolean) {
  if (current === 'COMPLETED') return current;
  return verified ? 'CONFIRMED' : 'PENDING';
}

export function sameNotice(
  notice: { appointmentId: string | null; amount: number; currency: string },
  paid: { appointmentId: string; amount: number; currency: string },
) {
  return notice.appointmentId === paid.appointmentId
    && notice.currency === paid.currency
    && Math.round(notice.amount * 100) === Math.round(paid.amount * 100);
}

export function acceptPayment(input: {
  reference: unknown;
  appointmentId: unknown;
  amount: unknown;
  currency: unknown;
}) {
  const reference = typeof input.reference === 'string' ? input.reference.trim() : '';
  const appointmentId = typeof input.appointmentId === 'string' ? input.appointmentId.trim() : '';
  const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
  const amount = readAmount(input.amount);
  if (!/^[A-Za-z0-9._:-]{8,80}$/.test(reference)) {
    return { ok: false as const, status: 400, message: 'Falta la referencia del cobro.' };
  }
  if (!appointmentId || appointmentId.length > 40) {
    return { ok: false as const, status: 400, message: 'Falta la cita que se quiere pagar.' };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false as const, status: 400, message: 'El importe del cobro no es válido.' };
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false as const, status: 400, message: 'La moneda debe indicarse con tres letras.' };
  }
  return { ok: true as const, reference, appointmentId, amount, currency };
}

function readAmount(value: unknown) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) return Number(value.trim());
  return Number.NaN;
}

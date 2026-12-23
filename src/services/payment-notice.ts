import db from '../config/prisma';
import appointmentService from './appointment.service';
import { assistantView, isActive } from './assistant-access';
import { acceptPayment, sameNotice, settleDecision, statusAfterPayment } from './payment-settlement';
import { amountDue, balanceAfter } from './booking-terms';
import { emailBarberAboutBooking } from './booking-email';
import { isUniqueConstraint } from '../utils/prisma-error';

export class PaymentSettlementError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function present(notice: {
  reference: string;
  outcome: string;
  reason: string | null;
  appointmentId: string | null;
}, replayed: boolean) {
  return {
    reference: notice.reference,
    outcome: notice.outcome,
    reason: notice.reason,
    replayed,
    appointmentId: notice.appointmentId,
  };
}

export async function recordPayment(input: {
  reference: unknown;
  appointmentId: unknown;
  amount: unknown;
  currency: unknown;
}) {
  const accepted = acceptPayment(input);
  if (!accepted.ok) throw new PaymentSettlementError(accepted.status, accepted.message);
  const known = await db.appointment.findUnique({
    where: { id: accepted.appointmentId },
    select: { barberId: true },
  });
  const paymentsActive = known ? isActive(await assistantView(known.barberId), 'payments') : false;

  const save = () => db.$transaction(async (tx) => {
    const existing = await tx.paymentNotice.findUnique({ where: { reference: accepted.reference } });
    if (existing) {
      if (!sameNotice(existing, accepted)) {
        throw new PaymentSettlementError(409, 'Esa referencia ya se usó para otro cobro.');
      }
      return { ...present(existing, true), settled: null, tookDeposit: false };
    }
    const appointment = await tx.appointment.findUnique({
      where: { id: accepted.appointmentId },
      include: {
        service: { select: { price: true } },
        barber: { select: { priceCurrencyCode: true } },
      },
    });
    const due = appointment ? amountDue({
      paymentStatus: appointment.paymentStatus,
      requiredAmount: appointment.requiredAmount,
      balanceDue: appointment.balanceDue,
      agreedPrice: appointment.agreedPrice ?? appointment.totalPrice,
      servicePrice: appointment.service?.price ?? null,
    }) : null;
    const decision = settleDecision({
      found: Boolean(appointment),
      status: appointment?.status ?? '',
      paymentStatus: appointment?.paymentStatus ?? null,
      amount: due,
      currency: appointment?.agreedCurrency ?? appointment?.barber.priceCurrencyCode ?? null,
      paymentsActive,
    }, accepted);
    let settled: 'VERIFIED' | 'PARTIAL' | null = null;
    if (decision.outcome === 'applied' && appointment && due != null) {
      const stillOwed = appointment.paymentStatus === 'PARTIAL'
        ? due
        : appointment.agreedPrice ?? appointment.totalPrice ?? appointment.service?.price ?? due;
      const next = balanceAfter(stillOwed, due);
      settled = next.paymentStatus;
      await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          paymentStatus: next.paymentStatus,
          balanceDue: next.balance,
          holdUntil: null,
          status: statusAfterPayment(appointment.status, true),
        },
      });
    }
    const notice = await tx.paymentNotice.create({
      data: {
        reference: accepted.reference,
        appointmentId: accepted.appointmentId,
        amount: accepted.amount,
        currency: accepted.currency,
        outcome: decision.outcome,
        reason: decision.reason,
      },
    });
    return { ...present(notice, false), settled, tookDeposit: Boolean(appointment?.requiredAmount) };
  });

  let saved: Awaited<ReturnType<typeof save>>;
  try {
    saved = await save();
  } catch (error) {
    if (error instanceof PaymentSettlementError) throw error;
    if (!isUniqueConstraint(error)) throw error;
    const existing = await db.paymentNotice.findUnique({ where: { reference: accepted.reference } });
    if (!existing) throw error;
    if (!sameNotice(existing, accepted)) {
      throw new PaymentSettlementError(409, 'Esa referencia ya se usó para otro cobro.');
    }
    saved = { ...present(existing, true), settled: null, tookDeposit: false };
  }
  if (saved.outcome === 'applied' && !saved.replayed && saved.settled === 'VERIFIED') {
    await appointmentService.verifyPayment(accepted.appointmentId, true).catch(() => undefined);
  }
  const { tookDeposit, ...result } = saved;
  if (result.outcome === 'applied' && tookDeposit) void emailBarberAboutBooking(accepted.appointmentId);
  return result;
}

export function listUnmatchedPayments() {
  return db.paymentNotice.findMany({
    where: { outcome: 'review' },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

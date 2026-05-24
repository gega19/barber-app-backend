import prisma from '../config/prisma';

/** Cliente DB opcional (p. ej. transacción Prisma). */
type DbClient = {
  barberPaymentOption: { findUnique: typeof prisma.barberPaymentOption.findUnique };
  paymentMethod: { findUnique: typeof prisma.paymentMethod.findUnique };
};

export type ResolvedPaymentDisplay = {
  paymentMethodName: string | null;
};

/**
 * Valida el id enviado por el cliente al reservar.
 * - Si el barbero tiene opciones propias: solo acepta id de BarberPaymentOption.
 * - Si no tiene ninguna: acepta id de PaymentMethod global (comportamiento legacy).
 */
export async function validatePaymentSelectionForBarber(
  barberId: string,
  paymentMethodId: string,
): Promise<{ barberPaymentOptionId: string | null; legacyPaymentMethodId: string | null }> {
  const customCount = await prisma.barberPaymentOption.count({
    where: { barberId, isEnabled: true },
  });

  if (customCount > 0) {
    const opt = await prisma.barberPaymentOption.findFirst({
      where: { id: paymentMethodId, barberId, isEnabled: true },
    });
    if (!opt) {
      throw new Error('Método de pago no válido para este barbero');
    }
    return { barberPaymentOptionId: opt.id, legacyPaymentMethodId: null };
  }

  const legacy = await prisma.paymentMethod.findFirst({
    where: { id: paymentMethodId, isActive: true },
  });
  if (!legacy) {
    throw new Error('Método de pago no válido');
  }
  return { barberPaymentOptionId: null, legacyPaymentMethodId: legacy.id };
}

export async function resolvePaymentMethodDisplay(
  barberPaymentOptionId: string | null | undefined,
  legacyPaymentMethodId: string | null | undefined,
  db: DbClient = prisma,
): Promise<ResolvedPaymentDisplay> {
  if (barberPaymentOptionId) {
    const opt = await db.barberPaymentOption.findUnique({
      where: { id: barberPaymentOptionId },
      select: { label: true },
    });
    return { paymentMethodName: opt?.label ?? null };
  }
  if (legacyPaymentMethodId) {
    const pm = await db.paymentMethod.findUnique({
      where: { id: legacyPaymentMethodId },
      select: { name: true },
    });
    return { paymentMethodName: pm?.name ?? null };
  }
  return { paymentMethodName: null };
}

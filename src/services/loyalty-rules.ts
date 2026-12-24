export type RewardRule = { visits: number; type: 'free' | 'percent'; percent: number; serviceIds: string[] };
export type ProgramInput = {
  isActive: boolean;
  delivery: 'auto' | 'manual';
  rewards: RewardRule[];
  stampDays: number | null;
  rewardDays: number;
};

const whole = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function acceptProgram(input: Record<string, unknown>): { ok: true; program: ProgramInput } | { ok: false; message: string } {
  const fail = (message: string) => ({ ok: false as const, message });
  if (typeof input.isActive !== 'boolean') return fail('Indica si la tarjeta está activa.');
  if (input.delivery !== 'auto' && input.delivery !== 'manual') return fail('Elige si la tarjeta se entrega sola o a mano.');
  if (!Array.isArray(input.rewards) || input.rewards.length < 1 || input.rewards.length > 2) return fail('La tarjeta lleva uno o dos premios.');
  const rewards: RewardRule[] = [];
  for (const raw of input.rewards as Record<string, unknown>[]) {
    const previous = rewards[rewards.length - 1]?.visits ?? 0;
    if (!whole(raw?.visits, 2, 24) || raw.visits - previous < 2 || raw.visits - previous > 12) {
      return fail('Entre un premio y otro van de 2 a 12 visitas.');
    }
    if (raw.type !== 'free' && raw.type !== 'percent') return fail('El premio es gratis o un porcentaje menos.');
    if (raw.type === 'percent' && !whole(raw.percent, 5, 95)) return fail('El descuento va del 5 al 95 %.');
    const serviceIds = raw.serviceIds ?? [];
    if (!Array.isArray(serviceIds) || serviceIds.length > 100 || serviceIds.some((id) => typeof id !== 'string' || !id)) {
      return fail('Revisa los servicios que cubre el premio.');
    }
    rewards.push({
      visits: raw.visits,
      type: raw.type,
      percent: raw.type === 'free' ? 100 : raw.percent as number,
      serviceIds: [...new Set(serviceIds as string[])],
    });
  }
  const stampDays = input.stampDays ?? null;
  if (stampDays !== null && !whole(stampDays, 30, 365)) return fail('El plazo de la tarjeta va de 30 a 365 días.');
  const rewardDays = input.rewardDays ?? 60;
  if (!whole(rewardDays, 15, 365)) return fail('El premio se puede usar entre 15 y 365 días.');
  return { ok: true, program: { isActive: input.isActive, delivery: input.delivery, rewards, stampDays, rewardDays } };
}

export function rewardLabel(reward: { type: string; percent: number }) {
  return reward.type === 'free' ? 'Corte gratis' : `${reward.percent} % menos`;
}

export function earned(rules: RewardRule[], stamps: number) {
  return rules.filter((rule) => rule.visits <= stamps);
}

export function lastVisit(rules: RewardRule[]) {
  return rules[rules.length - 1].visits;
}

/** The booking day has to fall within the prize's validity, both when booking and when moving the visit. */
export const lastsUntil = (reward: { expiresAt: Date }, day: Date) => day <= reward.expiresAt;

export function rewardProblem(
  reward: { status: string; expiresAt: Date; serviceIds: string[] },
  booking: { serviceId: string | null; day: Date; now: Date },
) {
  if (reward.status !== 'AVAILABLE') return 'Ese premio ya está en uso.';
  if (reward.expiresAt <= booking.now) return 'Ese premio ya venció.';
  if (!lastsUntil(reward, booking.day)) return 'Elige una fecha antes de que venza tu premio.';
  if (reward.serviceIds.length > 0 && (!booking.serviceId || !reward.serviceIds.includes(booking.serviceId))) {
    return 'Tu premio no cubre ese servicio.';
  }
  return null;
}

export const enabledFor = (allowed: string[], barberId: string) => allowed.includes('*') || allowed.includes(barberId);

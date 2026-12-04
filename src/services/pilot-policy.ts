import { z } from 'zod';

export const catalog = {
  bookings: 'Reservas por chat',
  payments: 'Verificación de pagos',
  reminders: 'Recordatorios',
  summaries: 'Resumen mensual',
};
export type Feature = keyof typeof catalog;
export const features = Object.keys(catalog) as Feature[];
const ids = z.array(z.string().min(1).max(150)).max(10000);
const audience = z.object({
  all: z.boolean(),
  paused: z.boolean(),
  include: ids,
  exclude: ids,
  includeGroups: ids,
  excludeGroups: ids,
});
const group = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  members: ids,
});
export const policySchema = z
  .object({
    supportEmail: z.union([z.literal(''), z.string().email().max(254)]),
    groups: z.array(group).max(500),
    rules: z.object({
      bookings: audience,
      payments: audience,
      reminders: audience,
      summaries: audience,
    }),
  })
  .superRefine((p, ctx) => {
    const groups = new Set(p.groups.map((g) => g.id));
    if (
      groups.size !== p.groups.length ||
      Object.values(p.rules).some((r) =>
        [...r.includeGroups, ...r.excludeGroups].some((id) => !groups.has(id)),
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Grupo duplicado o desconocido',
      });
    }
  });
export type Policy = z.infer<typeof policySchema>;
export function initialPolicy(): Policy {
  const rule = () => ({
    all: false,
    paused: false,
    include: [],
    exclude: [],
    includeGroups: [],
    excludeGroups: [],
  });
  return {
    supportEmail: '',
    groups: [],
    rules: {
      bookings: rule(),
      payments: rule(),
      reminders: rule(),
      summaries: rule(),
    },
  };
}
export function decision(policy: Policy, feature: Feature, barber: string) {
  const r = policy.rules[feature];
  const member = (selected: string[]) =>
    policy.groups.some(
      (g) => selected.includes(g.id) && g.members.includes(barber),
    );
  if (r.paused) return { allowed: false, reason: 'Piloto pausado' };
  if (r.exclude.includes(barber) || member(r.excludeGroups))
    return { allowed: false, reason: 'Exclusión explícita' };
  if (r.include.includes(barber))
    return { allowed: true, reason: 'Inclusión individual' };
  if (member(r.includeGroups))
    return { allowed: true, reason: 'Incluido por grupo' };
  return {
    allowed: r.all,
    reason: r.all ? 'Todos los barberos' : 'Fuera del piloto',
  };
}

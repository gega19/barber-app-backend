import { Prisma } from '@prisma/client';
import db from '../config/prisma';
import { config } from '../config/env';
import { normalizePhoneToE164 } from '../utils/phone';
import notificationService from './notification.service';
import { RetentionError } from './retention.service';
import { RewardRule, acceptProgram, earned, enabledFor, lastVisit, rewardLabel, rewardProblem } from './loyalty-rules';

type Tx = Prisma.TransactionClient;
type Program = Prisma.LoyaltyProgramGetPayload<object>;
type Client = { userId: string } | { phone: string };

const days = (count: number, from = new Date()) => new Date(from.getTime() + count * 86_400_000);
const rulesOf = (value: Prisma.JsonValue) => value as unknown as RewardRule[];
const enabled = (barberId: string) => enabledFor(config.loyaltyBarberIds, barberId);

/** Stamps for one program are placed one at a time. */
const lockProgram = (tx: Tx, id: string) => tx.$queryRaw`SELECT "id" FROM "loyalty_programs" WHERE "id" = ${id} FOR UPDATE`;

function openCard(tx: Tx, program: Program, client: Client) {
  return tx.loyaltyCard.create({
    data: {
      programId: program.id,
      ...client,
      rewards: program.rewards as Prisma.InputJsonValue,
      expiresAt: program.stampDays ? days(program.stampDays) : null,
    },
  });
}

/** Returns the live card, retiring an overdue one. `lapsed` tells a client who had a card from one who never did. */
async function currentCard(tx: Tx, programId: string, client: Client) {
  const card = await tx.loyaltyCard.findFirst({ where: { programId, ...client, status: 'ACTIVE' } });
  if (!card?.expiresAt || card.expiresAt > new Date()) return { card, lapsed: false };
  await tx.loyaltyCard.update({ where: { id: card.id }, data: { status: 'EXPIRED' } });
  return { card: null, lapsed: true };
}

async function placeStamp(tx: Tx, program: Program, client: Client, appointmentId: string, given = false) {
  const current = await currentCard(tx, program.id, client);
  if (!current.card && !current.lapsed && !given && program.delivery === 'manual') return null;
  const card = current.card ?? await openCard(tx, program, client);
  await tx.loyaltyStamp.create({ data: { cardId: card.id, appointmentId } });
  const stamps = await tx.loyaltyStamp.count({ where: { cardId: card.id } });
  const rules = rulesOf(card.rewards);
  const held = new Set((await tx.loyaltyReward.findMany({ where: { cardId: card.id }, select: { visits: true } })).map((item) => item.visits));
  const won = earned(rules, stamps).filter((rule) => !held.has(rule.visits));
  for (const rule of won) {
    await tx.loyaltyReward.create({
      data: { cardId: card.id, barberId: program.barberId, ...client, ...rule, expiresAt: days(program.rewardDays) },
    });
  }
  if (stamps >= lastVisit(rules)) await tx.loyaltyCard.update({ where: { id: card.id }, data: { status: 'COMPLETED' } });
  return { stamps, won, next: rules.find((rule) => rule.visits > stamps) ?? null };
}

async function clientOf(tx: Tx, row: { userId: string | null; clientPhone: string | null }): Promise<Client | null> {
  if (row.userId) return { userId: row.userId };
  const phone = row.clientPhone ? normalizePhoneToE164(row.clientPhone) : '';
  if (!phone) return null;
  const owner = await tx.user.findFirst({ where: { phone, phoneVerifiedAt: { not: null } }, select: { id: true } });
  return owner ? { userId: owner.id } : { phone };
}

/** Brings stamps and prizes in line with the appointment's current status. Safe to repeat. */
export async function syncAppointment(appointmentId: string) {
  const result = await db.$transaction(async (tx) => {
    const row = await tx.appointment.findUnique({
      where: { id: appointmentId },
      include: { loyaltyStamp: { include: { card: true } }, loyaltyReward: true, barber: { select: { name: true, email: true, loyaltyProgram: true } }, user: { select: { email: true } } },
    });
    if (!row) return null;
    if (row.loyaltyReward) {
      const status = row.status === 'COMPLETED' ? 'USED' : row.status === 'CANCELLED' ? 'AVAILABLE' : 'RESERVED';
      await tx.loyaltyReward.update({
        where: { id: row.loyaltyReward.id },
        data: { status, ...(status === 'AVAILABLE' && { appointmentId: null }) },
      });
      return null;
    }
    if (row.status !== 'COMPLETED') {
      if (row.loyaltyStamp?.card.status === 'ACTIVE') await tx.loyaltyStamp.delete({ where: { id: row.loyaltyStamp.id } });
      return null;
    }
    const program = row.barber.loyaltyProgram;
    // A visit paid with a prize never earns a stamp, and barbers do not stamp themselves.
    if (!program?.isActive || !enabled(row.barberId) || row.rewardLabel || row.user?.email === row.barber.email) return null;
    await lockProgram(tx, program.id);
    if (await tx.loyaltyStamp.findUnique({ where: { appointmentId } })) return null;
    const client = await clientOf(tx, row);
    const placed = client && await placeStamp(tx, program, client, appointmentId);
    return placed && 'userId' in client ? { ...placed, userId: client.userId, barberId: row.barberId, barberName: row.barber.name } : null;
  });
  if (result) void announce(result);
}

async function announce(news: { userId: string; barberId: string; barberName: string; stamps: number; won: RewardRule[]; next: RewardRule | null }) {
  const missing = news.next ? news.next.visits - news.stamps : 0;
  const message = news.won.length > 0
    ? { title: '¡Ganaste un premio!', body: `${rewardLabel(news.won[news.won.length - 1])} con ${news.barberName}. Úsalo en tu próxima cita.` }
    : { title: 'Tienes un sello nuevo', body: `${missing === 1 ? 'Con tu próxima visita' : `Con ${missing} visitas más`} ganas un premio con ${news.barberName}.` };
  await notificationService.sendNotificationToUser(news.userId, { ...message, data: { type: 'loyalty_stamp', barberId: news.barberId } })
    .catch((error) => console.error('[loyalty] No se pudo avisar del sello:', error));
}

/** The visit is already saved, so a loyalty problem is logged and can be repaired by syncing again. */
export async function syncQuietly(appointmentId: string) {
  await syncAppointment(appointmentId).catch((error) => console.error(`[loyalty] Cita ${appointmentId} sin sincronizar:`, error));
}

export async function reserveReward(tx: Tx, input: { rewardId: string; userId: string | null; barberId: string; serviceId: string | null; day: Date }) {
  if (!input.userId) throw new RetentionError(401, 'Inicia sesión para usar tu premio.');
  const reward = await tx.loyaltyReward.findFirst({ where: { id: input.rewardId, userId: input.userId, barberId: input.barberId } });
  if (!reward) throw new RetentionError(404, 'No encontramos ese premio.');
  const problem = rewardProblem(reward, { serviceId: input.serviceId, day: input.day, now: new Date() });
  if (problem) throw new RetentionError(409, problem);
  const claim = await tx.loyaltyReward.updateMany({ where: { id: reward.id, status: 'AVAILABLE' }, data: { status: 'RESERVED' } });
  if (claim.count === 0) throw new RetentionError(409, 'Ese premio ya está en uso.');
  return { id: reward.id, percent: reward.percent, label: rewardLabel(reward) };
}

export async function releaseReward(appointmentId: string) {
  await db.loyaltyReward.updateMany({ where: { appointmentId, status: 'RESERVED' }, data: { status: 'AVAILABLE', appointmentId: null } });
}

/** Moves what was saved under a verified phone into the account. */
async function claimByPhone(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { phone: true, phoneVerifiedAt: true } });
  if (!user?.phone || !user.phoneVerifiedAt) return;
  const phone = user.phone;
  const waiting = await db.loyaltyCard.findMany({ where: { phone, userId: null }, select: { programId: true }, distinct: ['programId'] });
  for (const { programId } of waiting) {
    await db.$transaction(async (tx) => {
      await lockProgram(tx, programId);
      const program = await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: programId } });
      const guest = (await currentCard(tx, programId, { phone })).card;
      const own = (await currentCard(tx, programId, { userId })).card;
      if (guest && own) {
        const paid = await tx.loyaltyReward.aggregate({ where: { cardId: guest.id }, _max: { visits: true } });
        const stamps = await tx.loyaltyStamp.findMany({ where: { cardId: guest.id }, orderBy: { createdAt: 'asc' }, skip: paid._max.visits ?? 0 });
        await tx.loyaltyCard.update({ where: { id: guest.id }, data: { status: 'MERGED' } });
        await tx.loyaltyStamp.deleteMany({ where: { id: { in: stamps.map((stamp) => stamp.id) } } });
        for (const stamp of stamps) await placeStamp(tx, program, { userId }, stamp.appointmentId, true);
      }
      await tx.loyaltyCard.updateMany({ where: { programId, phone, userId: null }, data: { userId, phone: null } });
      await tx.loyaltyReward.updateMany({ where: { phone, userId: null, card: { programId } }, data: { userId, phone: null } });
    });
  }
}

const liveCard = (now: Date) => ({ status: 'ACTIVE', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] });

export async function myLoyalty(userId: string, barberId?: string) {
  await claimByPhone(userId);
  const now = new Date();
  const barber = { select: { id: true, name: true, image: true } };
  const [cards, rewards] = await Promise.all([
    db.loyaltyCard.findMany({
      where: { userId, ...liveCard(now), program: { isActive: true, ...(barberId && { barberId }) } },
      include: { program: { include: { barber } }, stamps: { select: { createdAt: true }, orderBy: { createdAt: 'asc' } } },
      orderBy: { updatedAt: 'desc' },
    }),
    db.loyaltyReward.findMany({
      where: { userId, status: { in: ['AVAILABLE', 'RESERVED'] }, ...(barberId && { barberId }), OR: [{ status: 'RESERVED' }, { expiresAt: { gt: now } }] },
      include: { card: { include: { program: { include: { barber } } } } },
      orderBy: { expiresAt: 'asc' },
    }),
  ]);
  return {
    cards: cards.map((card) => ({
      id: card.id, barber: card.program.barber, stamps: card.stamps.map((stamp) => stamp.createdAt), rewards: rulesOf(card.rewards), expiresAt: card.expiresAt,
    })),
    rewards: rewards.map((reward) => ({
      id: reward.id, barber: reward.card.program.barber, type: reward.type, percent: reward.percent, label: rewardLabel(reward),
      serviceIds: reward.serviceIds, status: reward.status, expiresAt: reward.expiresAt, appointmentId: reward.appointmentId,
    })),
  };
}

async function ownBarber(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  const barber = user && await db.barber.findUnique({ where: { email: user.email }, select: { id: true, email: true, loyaltyProgram: true } });
  if (!barber) throw new RetentionError(403, 'Solo los barberos tienen tarjeta para sus clientes.');
  return barber;
}

const present = (program: Program) => ({
  isActive: program.isActive, delivery: program.delivery, rewards: rulesOf(program.rewards), stampDays: program.stampDays, rewardDays: program.rewardDays,
});

export async function getProgram(userId: string) {
  const barber = await ownBarber(userId);
  const program = barber.loyaltyProgram;
  const [cards, available, used] = program ? await Promise.all([
    db.loyaltyCard.count({ where: { programId: program.id, ...liveCard(new Date()) } }),
    db.loyaltyReward.count({ where: { card: { programId: program.id }, status: { in: ['AVAILABLE', 'RESERVED'] }, expiresAt: { gt: new Date() } } }),
    db.loyaltyReward.count({ where: { card: { programId: program.id }, status: 'USED' } }),
  ]) : [0, 0, 0];
  return { enabled: enabled(barber.id), program: program && present(program), stats: { cards, available, used } };
}

export async function saveProgram(userId: string, body: Record<string, unknown>) {
  const barber = await ownBarber(userId);
  if (!enabled(barber.id)) throw new RetentionError(403, 'La tarjeta de clientes todavía no está disponible para tu cuenta.');
  const accepted = acceptProgram(body);
  if (!accepted.ok) throw new RetentionError(400, accepted.message);
  const services = [...new Set(accepted.program.rewards.flatMap((rule) => rule.serviceIds))];
  if (services.length !== await db.service.count({ where: { id: { in: services }, barberId: barber.id } })) {
    throw new RetentionError(400, 'Uno de los servicios elegidos no es tuyo.');
  }
  const data = { ...accepted.program, rewards: accepted.program.rewards as unknown as Prisma.InputJsonValue };
  return present(await db.loyaltyProgram.upsert({ where: { barberId: barber.id }, create: { barberId: barber.id, ...data }, update: data }));
}

export async function listClients(userId: string) {
  const barber = await ownBarber(userId);
  const visits = await db.appointment.findMany({
    where: { barberId: barber.id, status: { not: 'CANCELLED' }, OR: [{ userId: { not: null } }, { clientPhone: { not: null } }] },
    select: { userId: true, clientName: true, clientPhone: true, user: { select: { name: true, email: true, avatar: true } } },
    orderBy: { date: 'desc' },
    take: 2000,
  });
  const cards = barber.loyaltyProgram ? await db.loyaltyCard.findMany({
    where: { programId: barber.loyaltyProgram.id, ...liveCard(new Date()) },
    include: { _count: { select: { stamps: true } } },
  }) : [];
  const phones = [...new Set(visits.filter((visit) => !visit.userId).map((visit) => normalizePhoneToE164(visit.clientPhone!)))];
  const owners = new Map((await db.user.findMany({ where: { phone: { in: phones }, phoneVerifiedAt: { not: null } }, select: { id: true, phone: true } })).map((user) => [user.phone, user.id]));
  const byClient = new Map(cards.map((card) => [card.userId ?? card.phone, card]));
  const seen = new Map<string, object>();
  for (const visit of visits) {
    if (visit.user?.email === barber.email) continue;
    const phone = visit.userId ? null : normalizePhoneToE164(visit.clientPhone!);
    const id = visit.userId ?? owners.get(phone) ?? null;
    const key = id ?? phone;
    if (!key || seen.has(key)) continue;
    const card = byClient.get(key);
    seen.set(key, {
      userId: id, phone: id ? null : phone, name: visit.user?.name ?? visit.clientName ?? 'Cliente', avatar: visit.user?.avatar ?? null,
      card: card ? { stamps: card._count.stamps, rewards: rulesOf(card.rewards), expiresAt: card.expiresAt } : null,
    });
  }
  return [...seen.values()];
}

export async function giveCard(userId: string, body: Record<string, unknown>) {
  const barber = await ownBarber(userId);
  const program = barber.loyaltyProgram;
  if (!enabled(barber.id) || !program?.isActive) throw new RetentionError(409, 'Activa tu tarjeta antes de entregarla.');
  const known = (await listClients(userId)) as { userId: string | null; phone: string | null; card: object | null }[];
  const target = known.find((client) => (body.userId ? client.userId === body.userId : Boolean(body.phone) && client.phone === body.phone));
  if (!target) throw new RetentionError(404, 'Ese cliente todavía no ha reservado contigo.');
  const client: Client = target.userId ? { userId: target.userId } : { phone: target.phone! };
  await db.$transaction(async (tx) => {
    await lockProgram(tx, program.id);
    if ((await currentCard(tx, program.id, client)).card) throw new RetentionError(409, 'Ese cliente ya tiene su tarjeta.');
    await openCard(tx, program, client);
  });
  return { given: true };
}

export async function publicProgram(barberId: string) {
  if (!enabled(barberId)) return null;
  const program = await db.loyaltyProgram.findUnique({ where: { barberId } });
  return program?.isActive && program.delivery === 'auto' ? { rewards: rulesOf(program.rewards), stampDays: program.stampDays } : null;
}

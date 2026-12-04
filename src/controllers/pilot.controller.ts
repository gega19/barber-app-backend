import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import db from '../config/prisma';
import {
  catalog,
  decision,
  features,
  initialPolicy,
  policySchema,
  Policy,
} from '../services/pilot-policy';

async function current() {
  const row = await db.pilotRevision.findFirst({
    orderBy: { version: 'desc' },
  });
  return {
    version: row?.version ?? 0,
    policy: row ? policySchema.parse(row.policy) : initialPolicy(),
  };
}
const barbers = () =>
  db.barber.findMany({
    select: { id: true, name: true, email: true },
    orderBy: { name: 'asc' },
  });
export async function getMyFeatures(req: Request, res: Response) {
  const user = await db.user.findUnique({
    where: { id: req.user!.userId },
    select: { email: true },
  });
  const barber =
    user &&
    (await db.barber.findUnique({
      where: { email: user.email },
      select: { id: true },
    }));
  if (!barber) {
    res.sendStatus(403);
    return;
  }
  const { policy } = await current();
  res.json(
    features.map((key) => {
      const access = decision(policy, key, barber.id);
      const message =
        'Quiero probar ' +
        catalog[key] +
        '. Mi cuenta de barbero es ' +
        barber.id;
      const support =
        !access.allowed && !policy.rules[key].paused && policy.supportEmail
          ? 'mailto:' +
            policy.supportEmail +
            '?subject=' +
            encodeURIComponent(message)
          : null;
      return { key, label: catalog[key], ...access, support };
    }),
  );
}
export async function getAdmin(_req: Request, res: Response) {
  const [state, accounts, history] = await Promise.all([
    current(),
    barbers(),
    db.pilotRevision.findMany({
      take: 30,
      orderBy: { version: 'desc' },
      select: { version: true, actorId: true, createdAt: true },
    }),
  ]);
  res.json({ ...state, accounts, catalog, history });
}
export async function getRevision(req: Request, res: Response) {
  const version = z.coerce
    .number()
    .int()
    .positive()
    .safeParse(req.params.version);
  if (!version.success) {
    res.sendStatus(400);
    return;
  }
  const revision = await db.pilotRevision.findUnique({
    where: { version: version.data },
  });
  if (!revision) {
    res.sendStatus(404);
    return;
  }
  res.json(revision);
}
function audienceIds(p: Policy) {
  return [
    ...p.groups.flatMap((g) => g.members),
    ...Object.values(p.rules).flatMap((r) => [...r.include, ...r.exclude]),
  ];
}
export async function updatePolicy(req: Request, res: Response) {
  const { action } = req.params;
  if (!['preview', 'save'].includes(action)) {
    res.sendStatus(404);
    return;
  }
  const input = z
    .object({ version: z.number().int().nonnegative(), policy: policySchema })
    .safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: 'Configuración inválida' });
    return;
  }
  const { version, policy } = input.data;
  if (!policy.supportEmail) {
    res
      .status(400)
      .json({
        message: 'Configura el correo de soporte antes de abrir el piloto.',
      });
    return;
  }
  const [previous, accounts] = await Promise.all([current(), barbers()]);
  if (previous.version !== version) {
    res.sendStatus(409);
    return;
  }
  const known = new Set(accounts.map((a) => a.id));
  const existingIds = new Set(audienceIds(previous.policy));
  if (
    audienceIds(policy).some((id) => !known.has(id) && !existingIds.has(id))
  ) {
    res.sendStatus(400);
    return;
  }
  if (action === 'preview') {
    res.json(
      features.map((key) => {
        const results = accounts.map((a) => ({
          id: a.id,
          ...decision(policy, key, a.id),
          before: decision(previous.policy, key, a.id).allowed,
        }));
        return {
          key,
          gained: results.filter((r) => r.allowed && !r.before).length,
          lost: results.filter((r) => !r.allowed && r.before).length,
          results,
        };
      }),
    );
    return;
  }
  try {
    await db.pilotRevision.create({
      data: { version: version + 1, actorId: req.user!.userId, policy },
    });
    res.sendStatus(201);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      res.sendStatus(409);
      return;
    }
    throw error;
  }
}

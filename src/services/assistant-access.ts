import db from '../config/prisma';
import { activationView, channelOf, choicesOf } from './assistant-activation';
import { Feature, initialPolicy, policySchema } from './pilot-policy';

export async function assistantView(barberId: string) {
  const [revision, setting] = await Promise.all([
    db.pilotRevision.findFirst({ orderBy: { version: 'desc' } }),
    db.assistantSetting.findUnique({ where: { barberId } }),
  ]);
  const policy = revision ? policySchema.parse(revision.policy) : initialPolicy();
  return activationView(policy, barberId, choicesOf(setting), channelOf(setting), policy.supportEmail);
}

export function isActive(view: Awaited<ReturnType<typeof assistantView>>, feature: Feature) {
  return view.features.some((item) => item.key === feature && item.active);
}

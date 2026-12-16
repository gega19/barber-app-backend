import { Request, Response } from 'express';
import { config } from '../config/env';
import db from '../config/prisma';
import { barberForUser } from '../services/barber-account';
import {
  activationView,
  barberIdFromRef,
  channelOf,
  choicesOf,
  externalRef,
  nextChoices,
} from '../services/assistant-activation';
import { Feature, decision, features, initialPolicy, policySchema } from '../services/pilot-policy';
import { acceptCollection, collectionOf } from '../services/booking-terms';
import { acceptGreeting } from '../services/assistant-greeting';
import { activateBookingFlow, confirmWhatsapp, deactivateBookingFlow, startWhatsapp } from '../services/pulbot-whatsapp';

const previewConnector = 'local-dev';

async function policy() {
  const row = await db.pilotRevision.findFirst({ orderBy: { version: 'desc' } });
  return row ? policySchema.parse(row.policy) : initialPolicy();
}

async function settingFor(barberId: string) {
  return db.assistantSetting.findUnique({ where: { barberId } });
}

function assistantResponse(current: Awaited<ReturnType<typeof policy>>, barberId: string, setting: Awaited<ReturnType<typeof settingFor>>) {
  return {
    ...activationView(current, barberId, choicesOf(setting), channelOf(setting), current.supportEmail),
    collection: collectionOf(setting),
    greeting: setting?.greeting.trim() ?? '',
  };
}

export async function getAssistant(req: Request, res: Response) {
  const barber = await barberForUser(req.user!.userId);
  if (!barber) {
    res.sendStatus(403);
    return;
  }
  const [current, setting] = await Promise.all([policy(), settingFor(barber.id)]);
  res.json(assistantResponse(current, barber.id, setting));
}

export async function setFeature(req: Request, res: Response) {
  const feature = req.params.key as Feature;
  const enabled = req.body?.enabled;
  if (!features.includes(feature) || typeof enabled !== 'boolean') {
    res.status(400).json({ message: 'Indica la función y si queda activa.' });
    return;
  }
  const barber = await barberForUser(req.user!.userId);
  if (!barber) {
    res.sendStatus(403);
    return;
  }
  const [current, setting] = await Promise.all([policy(), settingFor(barber.id)]);
  const result = nextChoices(current, barber.id, choicesOf(setting), feature, enabled);
  if (!result.ok) {
    res.status(403).json({ message: 'Esta función no está habilitada en tu cuenta.' });
    return;
  }
  const saved = await db.assistantSetting.upsert({
    where: { barberId: barber.id },
    create: { barberId: barber.id, ...result.choices },
    update: result.choices,
  });
  res.json(assistantResponse(current, barber.id, saved));
}

export async function setCollection(req: Request, res: Response) {
  const accepted = acceptCollection(req.body ?? {});
  if (!accepted.ok) {
    res.status(accepted.status).json({ message: accepted.message });
    return;
  }
  const barber = await barberForUser(req.user!.userId);
  if (!barber) {
    res.sendStatus(403);
    return;
  }
  const current = await policy();
  if (!decision(current, 'bookings', barber.id).allowed) {
    res.status(403).json({ message: 'Las reservas por chat no están habilitadas en tu cuenta.' });
    return;
  }
  const saved = await db.assistantSetting.upsert({
    where: { barberId: barber.id },
    create: {
      barberId: barber.id,
      collectionMode: accepted.mode,
      depositPercent: accepted.percent,
      holdMinutes: accepted.holdMinutes,
    },
    update: {
      collectionMode: accepted.mode,
      depositPercent: accepted.percent,
      holdMinutes: accepted.holdMinutes,
    },
  });
  res.json(assistantResponse(current, barber.id, saved));
}

export async function setGreeting(req: Request, res: Response) {
  const accepted = acceptGreeting(req.body ?? {});
  if (!accepted.ok) {
    res.status(accepted.status).json({ message: accepted.message });
    return;
  }
  const barber = await barberForUser(req.user!.userId);
  if (!barber) {
    res.sendStatus(403);
    return;
  }
  const current = await policy();
  if (!decision(current, 'bookings', barber.id).allowed) {
    res.status(403).json({ message: 'Las reservas por chat no están habilitadas en tu cuenta.' });
    return;
  }
  const saved = await db.assistantSetting.upsert({
    where: { barberId: barber.id },
    create: { barberId: barber.id, greeting: accepted.text },
    update: { greeting: accepted.text },
  });
  res.json(assistantResponse(current, barber.id, saved));
}

export async function beginWhatsapp(req: Request, res: Response) {
  const barber = await barberForUser(req.user!.userId);
  if (!barber) {
    res.sendStatus(403);
    return;
  }
  const [current, setting] = await Promise.all([policy(), settingFor(barber.id)]);
  const view = activationView(current, barber.id, choicesOf(setting), channelOf(setting), '');
  if (!view.channel.required) {
    res.status(409).json({ message: 'Activa reservas o recordatorios antes de conectar WhatsApp.' });
    return;
  }
  const ref = externalRef(barber.id);
  const client = req.body?.client === 'web' ? 'web' : 'app';
  const returnUrl = `${config.publicApiUrl}/api/assistant/whatsapp/return?client=${client}`;
  if (!config.pulbot.apiKey) {
    if (config.nodeEnv === 'production') {
      res.status(503).json({ message: 'La conexión de WhatsApp no está configurada.' });
      return;
    }
    const authorizeUrl = `${returnUrl}&oauth=success&connector_id=${previewConnector}&external_ref=${encodeURIComponent(ref)}`;
    res.json({ authorizeUrl, preview: true });
    return;
  }
  try {
    res.json({ authorizeUrl: await startWhatsapp(ref, returnUrl), preview: false });
  } catch {
    res.status(502).json({ message: 'No se pudo abrir la conexión de WhatsApp.' });
  }
}

function finish(req: Request, res: Response, ok: boolean, reason = '') {
  if (req.query.client === 'web') {
    const query = ok ? 'whatsapp=connected' : `whatsapp=error&reason=${encodeURIComponent(reason)}`;
    res.redirect(`${config.publicAppUrl}/assistant?${query}`);
    return;
  }
  const title = ok ? 'WhatsApp conectado' : 'No se pudo conectar';
  const detail = ok
    ? 'Vuelve a la app de Bartop. Ahí verás la función encendida.'
    : 'Vuelve a la app de Bartop e inténtalo otra vez.';
  res.type('html').send(`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#111;color:#f5f5f5;font-family:sans-serif"><main style="max-width:24rem;padding:2rem;text-align:center"><h1 style="font-size:1.5rem">${title}</h1><p style="color:#a6aca5;line-height:1.5">${detail}</p><a href="${config.publicAppUrl}/assistant" style="color:#c9a961">Continuar en la versión web</a></main></body></html>`);
}

export async function completeWhatsapp(req: Request, res: Response) {
  const ref = String(req.query.external_ref || '');
  const connectorId = String(req.query.connector_id || '');
  const barberId = barberIdFromRef(ref);
  if (req.query.oauth !== 'success' || !barberId) {
    finish(req, res, false, String(req.query.reason || 'authorization_failed'));
    return;
  }
  const barber = await db.barber.findUnique({ where: { id: barberId }, select: { id: true } });
  if (!barber) {
    finish(req, res, false, 'unknown_barber');
    return;
  }
  let name = 'WhatsApp de atención';
  let preview = false;
  if (!config.pulbot.apiKey) {
    if (config.nodeEnv === 'production' || connectorId !== previewConnector) {
      finish(req, res, false, 'not_configured');
      return;
    }
    name = 'Conexión de prueba de este equipo';
    preview = true;
  } else {
    try {
      const confirmed = await confirmWhatsapp(ref, connectorId);
      if (!confirmed) {
        finish(req, res, false, 'mismatch');
        return;
      }
      name = confirmed.name;
    } catch {
      finish(req, res, false, 'confirmation_failed');
      return;
    }
  }
  const previous = await db.assistantSetting.findUnique({
    where: { barberId },
    select: { whatsappConnectorId: true, whatsappPreview: true },
  });
  await db.assistantSetting.upsert({
    where: { barberId },
    create: { barberId, whatsappConnectorId: connectorId, whatsappName: name, whatsappPreview: preview },
    update: { whatsappConnectorId: connectorId, whatsappName: name, whatsappPreview: preview },
  });
  if (!preview) {
    try {
      await activateBookingFlow(connectorId);
    } catch (error) {
      // Keep the saved WhatsApp connection; log so a failed activation is not silent.
      console.error('[assistant] booking flow activation failed', { barberId, connectorId, error });
    }
  }
  const replaced = previous?.whatsappConnectorId;
  if (replaced && replaced !== connectorId && !previous.whatsappPreview) {
    try {
      await deactivateBookingFlow(replaced);
    } catch (error) {
      console.error('[assistant] old WhatsApp still on the booking flow', { barberId, connectorId: replaced, error });
    }
  }
  finish(req, res, true);
}

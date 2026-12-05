import db from '../config/prisma';
import { ChatBookingError } from './chat-booking';
import { barberIdFromRef } from './assistant-activation';

export const defaultGreeting =
  'Hola, qué tal. Te ayudo a agendar tu cita. ¿Qué te vas a hacer y para qué día?';

const maxLength = 400;

export function greetingOf(row: { greeting: string } | null) {
  const text = row?.greeting.trim() ?? '';
  return text || defaultGreeting;
}

export function acceptGreeting(input: { text: unknown }) {
  if (typeof input.text !== 'string') {
    return { ok: false as const, status: 400, message: 'Escribe el saludo o déjalo vacío para usar el de siempre.' };
  }
  const text = input.text.trim();
  if (text.length > maxLength) {
    return { ok: false as const, status: 400, message: 'El saludo puede tener hasta 400 caracteres.' };
  }
  if (/[{}]/.test(text)) {
    return { ok: false as const, status: 400, message: 'El saludo no puede incluir llaves.' };
  }
  return { ok: true as const, text };
}

export async function chatGreeting(externalRef: string) {
  const barberId = barberIdFromRef(externalRef);
  if (!barberId) {
    throw new ChatBookingError(400, 'Falta la barbería.');
  }
  const barber = await db.barber.findUnique({ where: { id: barberId }, select: { id: true } });
  if (!barber) {
    throw new ChatBookingError(404, 'No está esa barbería.');
  }
  const setting = await db.assistantSetting.findUnique({ where: { barberId }, select: { greeting: true } });
  return { greeting: greetingOf(setting) };
}

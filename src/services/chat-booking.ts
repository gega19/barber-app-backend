import { timingSafeEqual } from 'crypto';
import db from '../config/prisma';
import { config } from '../config/env';
import barberAvailabilityService from './barber-availability.service';
import serviceService from './service.service';
import { barberIdFromRef } from './assistant-activation';
import { assistantView, isActive } from './assistant-access';
import { guestContact } from '../utils/guest-contact';
import { isUniqueConstraint } from '../utils/prisma-error';
import { collectionOf, priceBooking, quoteCollection } from './booking-terms';
import { emailBarberAboutBooking } from './booking-email';
import { appointmentStorageYmd, endOfUtcDay, parseYmdAsUtcDate, startOfUtcDay } from '../utils/timezone';

export class ChatBookingError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type Held = {
  id: string;
  barberId: string;
  serviceId: string | null;
  phoneDigits: string;
  date: string;
  time: string;
};

type Requested = {
  requestId: string;
  barberId: string;
  serviceId: string;
  phoneDigits: string;
  date: string;
  time: string;
};

export function inboundAccess(presented: string | undefined, expected: string, production: boolean) {
  if (!expected) return production ? 'unconfigured' : 'open';
  const left = Buffer.from(presented || '');
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return 'rejected';
  return 'open';
}

export function slotOutcome(request: Requested, byRequest: Held | null, bySlot: Held | null) {
  const sameBooking = (held: Held) =>
    held.barberId === request.barberId &&
    held.serviceId === request.serviceId &&
    held.phoneDigits === request.phoneDigits &&
    held.date === request.date &&
    held.time === request.time;
  if (byRequest) {
    return sameBooking(byRequest) && (!bySlot || bySlot.id === byRequest.id)
      ? { replay: byRequest.id }
      : 'conflict';
  }
  if (bySlot) return sameBooking(bySlot) ? { replay: bySlot.id } : 'conflict';
  return 'create';
}

function held(row: {
  id: string;
  barberId: string;
  serviceId: string | null;
  clientPhone: string | null;
  date: Date;
  time: string;
} | null): Held | null {
  if (!row) return null;
  return {
    id: row.id,
    barberId: row.barberId,
    serviceId: row.serviceId,
    phoneDigits: (row.clientPhone || '').replace(/\D/g, ''),
    date: appointmentStorageYmd(row.date),
    time: row.time,
  };
}

async function openBarber(externalRef: string) {
  const barberId = barberIdFromRef(externalRef);
  if (!barberId) throw new ChatBookingError(404, 'No encontramos ese barbero.');
  const barber = await db.barber.findUnique({
    where: { id: barberId },
    select: { id: true, priceCurrencyCode: true },
  });
  if (!barber) throw new ChatBookingError(404, 'No encontramos ese barbero.');
  const view = await assistantView(barberId);
  if (!isActive(view, 'bookings')) {
    throw new ChatBookingError(403, 'Las reservas por chat no están activas para este barbero.');
  }
  return barber;
}

function present(appointment: {
  id: string;
  status: string;
  date: Date;
  time: string;
  clientName: string | null;
  clientPhone: string | null;
  paymentStatus: string | null;
  agreedPrice: number | null;
  agreedCurrency: string | null;
  requiredAmount: number | null;
  balanceDue: number | null;
  holdUntil: Date | null;
  service: { id: string; name: string; price: number } | null;
}, replayed: boolean) {
  return {
    id: appointment.id,
    replayed,
    status: appointment.status,
    date: appointmentStorageYmd(appointment.date),
    time: appointment.time,
    clientName: appointment.clientName,
    clientPhone: appointment.clientPhone,
    paymentStatus: appointment.paymentStatus,
    requiredAmount: appointment.requiredAmount,
    balanceDue: appointment.balanceDue,
    holdUntil: appointment.holdUntil?.toISOString() ?? null,
    service: appointment.service
      ? {
          id: appointment.service.id,
          name: appointment.service.name,
          price: appointment.agreedPrice ?? appointment.service.price,
          currency: appointment.agreedCurrency,
        }
      : null,
  };
}

export async function listChatServices(externalRef: string) {
  const barber = await openBarber(externalRef);
  const services = await serviceService.getBarberServices(barber.id);
  return {
    currency: barber.priceCurrencyCode,
    services: services.map((service) => ({
      id: service.id,
      name: service.name,
      description: service.description,
      price: service.price,
    })),
  };
}

/** "17:00" → "5:00 p. m.": clients read a 12-hour clock; bookings keep HH:MM. */
export function slotLabel(time: string) {
  const [hours, minutes] = time.split(':');
  const hour = Number(hours);
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? 'a. m.' : 'p. m.'}`;
}

export async function listChatSlots(externalRef: string, dateValue: string) {
  const barber = await openBarber(externalRef);
  const date = parseYmdAsUtcDate(dateValue);
  if (!date) throw new ChatBookingError(400, 'Usa una fecha YYYY-MM-DD.');
  const times = await barberAvailabilityService.getAvailableSlots(barber.id, date);
  return { date: dateValue, slots: times.map((time) => ({ time, label: slotLabel(time) })) };
}

export function acceptChatBooking(input: {
  serviceId: unknown;
  date: unknown;
  time: unknown;
  clientName: unknown;
  clientPhone: unknown;
  requestId: unknown;
}) {
  const contact = guestContact(input.clientName, input.clientPhone);
  const dateValue = typeof input.date === 'string' ? input.date : '';
  const time = typeof input.time === 'string' ? input.time : '';
  const requestId = typeof input.requestId === 'string' ? input.requestId : '';
  const serviceId = typeof input.serviceId === 'string' ? input.serviceId : '';
  const date = parseYmdAsUtcDate(dateValue);
  if (!contact) return { ok: false as const, status: 400, message: 'Escribe un nombre y un teléfono válidos.' };
  if (!date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return { ok: false as const, status: 400, message: 'Indica una fecha YYYY-MM-DD y una hora HH:MM.' };
  }
  if (!/^[A-Za-z0-9._:-]{8,80}$/.test(requestId)) {
    return { ok: false as const, status: 400, message: 'Falta la referencia de esta confirmación.' };
  }
  return { ok: true as const, contact, date, dateValue, time, requestId, serviceId };
}

export async function createChatBooking(input: {
  externalRef: string;
  serviceId: unknown;
  date: unknown;
  time: unknown;
  clientName: unknown;
  clientPhone: unknown;
  requestId: unknown;
}) {
  const accepted = acceptChatBooking(input);
  if (!accepted.ok) throw new ChatBookingError(accepted.status, accepted.message);
  const { contact, date, dateValue, time, requestId, serviceId } = accepted;
  const barber = await openBarber(input.externalRef);
  const service = await db.service.findFirst({ where: { id: serviceId, barberId: barber.id } });
  if (!service) throw new ChatBookingError(404, 'Ese servicio no está disponible.');
  const setting = await db.assistantSetting.findUnique({ where: { barberId: barber.id } });
  const terms = collectionOf(setting);
  const quoted = quoteCollection(service.price, terms.mode, terms.percent);
  if (!quoted.ok) throw new ChatBookingError(409, quoted.message);
  const holdUntil = quoted.holds ? new Date(Date.now() + terms.holdMinutes * 60_000) : null;
  const requested: Requested = {
    requestId,
    barberId: barber.id,
    serviceId,
    phoneDigits: contact.digits,
    date: dateValue,
    time,
  };
  const day = { gte: startOfUtcDay(date), lte: endOfUtcDay(date) };

  const read = async (client: Pick<typeof db, 'appointment'>) => {
    const [byRequest, bySlot] = await Promise.all([
      client.appointment.findUnique({ where: { chatRequestId: requestId } }),
      client.appointment.findFirst({
        where: { barberId: barber.id, time, date: day, status: { not: 'CANCELLED' } },
      }),
    ]);
    return slotOutcome(requested, held(byRequest), held(bySlot));
  };
  const replay = async (client: Pick<typeof db, 'appointment'>, id: string) => {
    const existing = await client.appointment.findUnique({ where: { id }, include: { service: true } });
    if (!existing) throw new ChatBookingError(409, 'Ese horario ya no está disponible.');
    return present(existing, true);
  };

  try {
    const saved = await db.$transaction(async (tx) => {
      const outcome = await read(tx);
      if (outcome === 'conflict') throw new ChatBookingError(409, 'Ese horario ya no está disponible.');
      if (outcome !== 'create') return replay(tx, outcome.replay);
      const slots = await barberAvailabilityService.getAvailableSlots(barber.id, date);
      if (!slots.includes(time)) throw new ChatBookingError(409, 'Ese horario ya no está disponible.');
      const created = await tx.appointment.create({
        data: {
          barberId: barber.id,
          serviceId: service.id,
          date: startOfUtcDay(date),
          time,
          status: quoted.holds ? 'PENDING' : 'CONFIRMED',
          paymentStatus: quoted.holds ? 'PENDING' : 'NOT_REQUIRED',
          clientName: contact.name,
          clientPhone: contact.phone,
          ...priceBooking(service.price, null),
          agreedPrice: service.price,
          agreedCurrency: barber.priceCurrencyCode,
          requiredAmount: quoted.holds ? quoted.required : null,
          balanceDue: quoted.holds ? service.price : null,
          holdUntil,
          chatRequestId: requestId,
        },
        include: { service: true },
      });
      return present(created, false);
    });
    if (!saved.replayed) void emailBarberAboutBooking(saved.id);
    return saved;
  } catch (error) {
    // The failed insert aborts its transaction in Postgres, so the winner is read outside it.
    if (!isUniqueConstraint(error)) throw error;
    const again = await read(db);
    if (again === 'create' || again === 'conflict') {
      throw new ChatBookingError(409, 'Ese horario ya no está disponible.');
    }
    return replay(db, again.replay);
  }
}

export function pulbotInboundStatus(header: string | undefined) {
  return inboundAccess(header, config.pulbot.inboundKey, config.nodeEnv === 'production');
}

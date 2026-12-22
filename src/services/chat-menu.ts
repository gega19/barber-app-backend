import { createHash } from 'crypto';
import db from '../config/prisma';
import { emitToBarberRoom } from '../socket/socket.server';
import { AppointmentCreatedData } from '../socket/socket.types';
import { formatDateTimeInSpanish } from '../utils/date-formatter';
import { getNowInTimezone, getTodayYmdInTimezone, parseYmdAsUtcDate } from '../utils/timezone';
import { barberIdFromRef } from './assistant-activation';
import { ChatBookingError, createChatBooking, listChatServices, listChatSlots, slotLabel } from './chat-booking';
import countryConfigService from './country-config.service';
import notificationService from './notification.service';

// WhatsApp rejects the whole message when any of these is exceeded.
const maxRows = 10;
const maxRowTitle = 24;
const maxRowDescription = 72;
const maxHeader = 60;
const daysAhead = 7;
const footer = 'Reservas por Bartop';
const fallbackName = 'Cliente de WhatsApp';

const weekdays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

type Row = { id: string; title: string; description?: string };
type Service = { id: string; name: string; price: number };

export type MenuReply = {
  kind: 'list' | 'buttons' | 'text' | 'human' | 'none';
  header: string;
  text: string;
  footer: string;
  button: string;
  sections: { title: string; rows: Row[] }[];
  buttons: { type: 'reply'; reply: { id: string; title: string } }[];
};

export type Step =
  | { name: 'start'; page: number }
  | { name: 'human' }
  | { name: 'days'; serviceId: string }
  | { name: 'hours'; serviceId: string; date: string; page: number }
  | { name: 'confirm' | 'book'; serviceId: string; date: string; time: string };

// Every tap carries the whole booking so far, so nothing depends on memory between messages.
export const tap = {
  start: (page = 0) => `bt|start|${page}`,
  human: () => 'bt|human',
  days: (serviceId: string) => `bt|days|${serviceId}`,
  hours: (serviceId: string, date: string, page = 0) => `bt|hours|${serviceId}|${date}|${page}`,
  confirm: (serviceId: string, date: string, time: string) => `bt|confirm|${serviceId}|${date}|${time}`,
  book: (serviceId: string, date: string, time: string) => `bt|book|${serviceId}|${date}|${time}`,
};

export function readTap(text: string): Step | null {
  const [mark, name, ...rest] = text.trim().split('|');
  if (mark !== 'bt') return null;
  const page = (value: string | undefined) => (/^\d{1,2}$/.test(value ?? '') ? Number(value) : 0);
  const [serviceId, date, last] = rest;
  if (name === 'human') return { name };
  if (name === 'days' && serviceId) return { name, serviceId };
  if (name === 'hours' && serviceId && parseYmdAsUtcDate(date ?? '')) {
    return { name, serviceId, date, page: page(last) };
  }
  if (
    (name === 'confirm' || name === 'book') && serviceId &&
    parseYmdAsUtcDate(date ?? '') && /^([01]\d|2[0-3]):[0-5]\d$/.test(last ?? '')
  ) {
    return { name, serviceId, date, time: last };
  }
  return { name: 'start', page: name === 'start' ? page(rest[0]) : 0 };
}

function clip(text: string, limit: number) {
  const chars = Array.from(text.trim());
  return chars.length <= limit ? chars.join('') : `${chars.slice(0, limit - 1).join('').trimEnd()}…`;
}

export function pageRows(rows: Row[], page: number, extras: Row[], next: (page: number) => string): Row[] {
  const room = maxRows - extras.length;
  if (rows.length <= room) return [...rows, ...extras];
  const size = room - 1;
  const pages = Math.ceil(rows.length / size);
  const current = page < pages ? page : 0;
  const following = (current + 1) % pages;
  return [
    ...rows.slice(current * size, (current + 1) * size),
    { id: next(following), title: following === 0 ? 'Volver al inicio' : 'Ver más opciones' },
    ...extras,
  ];
}

export function money(price: number, currency: string | null) {
  const amount = Number.isInteger(price) ? String(price) : price.toFixed(2);
  return !currency || currency === 'USD' ? `$${amount}` : `${amount} ${currency}`;
}

export function dayLabel(date: string, today: string) {
  const day = parseYmdAsUtcDate(date)!;
  const distance = Math.round((day.getTime() - parseYmdAsUtcDate(today)!.getTime()) / 86_400_000);
  const name = distance === 0 ? 'Hoy' : distance === 1 ? 'Mañana' : weekdays[day.getUTCDay()];
  return `${name} ${day.getUTCDate()} ${months[day.getUTCMonth()]}`;
}

export function upcomingDates(today: string) {
  const start = parseYmdAsUtcDate(today)!.getTime();
  return Array.from({ length: daysAhead }, (_, index) =>
    new Date(start + index * 86_400_000).toISOString().slice(0, 10));
}

function reply(kind: MenuReply['kind'], header: string, text: string, rest: Partial<MenuReply> = {}): MenuReply {
  return { kind, header: clip(header, maxHeader), text, footer, button: '', sections: [], buttons: [], ...rest };
}

function list(header: string, text: string, button: string, title: string, rows: Row[]) {
  const fitted = rows.map((row) => ({
    id: row.id,
    title: clip(row.title, maxRowTitle),
    ...(row.description ? { description: clip(row.description, maxRowDescription) } : {}),
  }));
  return reply('list', header, text, { button, sections: [{ title, rows: fitted }] });
}

function buttons(header: string, text: string, options: [string, string][]) {
  return reply('buttons', header, text, {
    buttons: options.map(([id, title]) => ({ type: 'reply' as const, reply: { id, title } })),
  });
}

export type MenuInput = { externalRef: string; text: string; sender: string; name: string; eventId: string };

async function findBarber(externalRef: string) {
  const barberId = barberIdFromRef(externalRef);
  const barber = barberId
    ? await db.barber.findUnique({ where: { id: barberId }, select: { id: true, name: true, email: true, country: true } })
    : null;
  if (!barber) throw new ChatBookingError(404, 'No encontramos ese barbero.');
  const [setting, timezone] = await Promise.all([
    db.assistantSetting.findUnique({ where: { barberId: barber.id }, select: { greeting: true } }),
    countryConfigService.getTimezone(barber.country),
  ]);
  return {
    id: barber.id,
    name: barber.name,
    email: barber.email,
    greeting: setting?.greeting.trim() ?? '',
    today: getTodayYmdInTimezone(timezone),
    clock: getNowInTimezone(timezone).toTimeString().slice(0, 5),
  };
}

async function findUpcoming(barberId: string, sender: string, today: string, clock: string) {
  const digits = sender.replace(/\D/g, '');
  const phones = [`+${digits}`, digits];
  if (digits.startsWith('58')) phones.push(`0${digits.slice(2)}`);
  const rows = await db.appointment.findMany({
    where: {
      barberId,
      clientPhone: { in: phones },
      date: { gte: parseYmdAsUtcDate(today)! },
      status: { in: ['PENDING', 'CONFIRMED'] },
    },
    select: { date: true, time: true, service: { select: { name: true } } },
    orderBy: [{ date: 'asc' }, { time: 'asc' }],
  });
  const next = rows.find((row) => row.date.toISOString().slice(0, 10) > today || row.time > clock);
  return next
    ? { date: next.date.toISOString().slice(0, 10), time: next.time, service: next.service?.name ?? 'Tu cita' }
    : null;
}

async function tellBarber(barberId: string, email: string, appointmentId: string) {
  try {
    const appointment = await db.appointment.findUnique({ where: { id: appointmentId } });
    if (!appointment) return;
    emitToBarberRoom(barberId, 'appointment:created', appointment as unknown as AppointmentCreatedData);
    const user = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) return;
    await notificationService.sendNotificationToUser(user.id, {
      title: 'Nueva Cita Reservada',
      body: `${appointment.clientName} reservó por WhatsApp para el ${formatDateTimeInSpanish(appointment.date, appointment.time)}`,
      data: { type: 'appointment_created', appointmentId, barberId },
    });
  } catch (error) {
    console.error('Error notifying barber about a chat booking:', error);
  }
}

export const liveSource = {
  findBarber,
  findUpcoming,
  tellBarber,
  services: listChatServices,
  slots: listChatSlots,
  book: createChatBooking,
};

export async function menuReply(input: MenuInput, source = liveSource): Promise<MenuReply> {
  const barber = await source.findBarber(input.externalRef);
  const catalog = await source.services(input.externalRef);
  const services: Service[] = catalog.services;
  const priced = (service: Service) => money(service.price, catalog.currency);
  const human: Row = { id: tap.human(), title: 'Hablar con el barbero' };
  const step = readTap(input.text);

  const askService = (text: string, page = 0) => {
    if (services.length === 0) {
      return buttons(barber.name, 'Todavía no hay servicios para reservar por aquí. ¿Quieres escribirle al barbero?', [
        [tap.human(), 'Hablar con él'],
      ]);
    }
    const rows = services.map((service) => ({
      id: tap.days(service.id),
      title: service.name,
      description: Array.from(service.name).length > maxRowTitle ? `${priced(service)} · ${service.name}` : priced(service),
    }));
    return list(barber.name, text, 'Ver servicios', 'Servicios', pageRows(rows, page, [human], tap.start));
  };

  const askDay = async (service: Service, notice = '') => {
    const days = await Promise.all(upcomingDates(barber.today).map(async (date) => ({
      date,
      count: (await source.slots(input.externalRef, date)).slots.length,
    })));
    const open = days.filter((day) => day.count > 0);
    if (open.length === 0) {
      return buttons(barber.name, `${notice}No quedan horas libres en los próximos ${daysAhead} días.`, [
        [tap.human(), 'Hablar con él'],
        [tap.start(), 'Ver servicios'],
      ]);
    }
    const rows = open.map((day) => ({
      id: tap.hours(service.id, day.date),
      title: dayLabel(day.date, barber.today),
      description: day.count === 1 ? '1 hora libre' : `${day.count} horas libres`,
    }));
    return list(barber.name, `${notice}${service.name} · ${priced(service)}\n¿Para qué día?`, 'Ver días', 'Días con cupo', [
      ...rows,
      { id: tap.start(), title: 'Cambiar servicio' },
      human,
    ]);
  };

  const askHour = async (service: Service, date: string, page: number, notice = '') => {
    if (!upcomingDates(barber.today).includes(date)) return askDay(service, 'Ese día ya no está disponible.\n\n');
    const { slots } = await source.slots(input.externalRef, date);
    if (slots.length === 0) return askDay(service, notice || 'Ese día ya no tiene horas libres.\n\n');
    const rows = slots.map((slot) => ({ id: tap.confirm(service.id, date, slot.time), title: slot.label }));
    return list(
      barber.name,
      `${notice}${service.name} · ${dayLabel(date, barber.today)}\n¿A qué hora?`,
      'Ver horas',
      'Horas libres',
      pageRows(rows, page, [{ id: tap.days(service.id), title: 'Cambiar día' }], (next) => tap.hours(service.id, date, next)),
    );
  };

  if (step?.name === 'human') {
    return reply('human', barber.name, `Listo. Escribe aquí lo que necesitas y ${barber.name} te responde por este chat.`);
  }

  if (!step || step.name === 'start') {
    if (!step) {
      const upcoming = await source.findUpcoming(barber.id, input.sender, barber.today, barber.clock);
      if (upcoming) {
        return buttons(
          barber.name,
          `Ya tienes una cita con ${barber.name}:\n${upcoming.service} · ${dayLabel(upcoming.date, barber.today)} · ${slotLabel(upcoming.time)}\n\n¿Qué necesitas?`,
          [[tap.start(), 'Reservar otra'], [tap.human(), 'Hablar con él']],
        );
      }
    }
    const hello = barber.greeting || `Hola, qué tal. Te ayudo a agendar tu cita con ${barber.name}.`;
    return askService(step ? '¿Qué te vas a hacer?' : `${hello}\n\nToca «Ver servicios» y elige uno.`, step?.page ?? 0);
  }

  const service = services.find((item) => item.id === step.serviceId);
  if (!service) return askService('Ese servicio ya no está disponible. Elige otro:');
  if (step.name === 'days') return askDay(service);
  if (step.name === 'hours') return askHour(service, step.date, step.page);

  const taken = 'Esa hora se acaba de ocupar.\n\n';
  const summary = `${service.name} · ${priced(service)}\n${dayLabel(step.date, barber.today)} · ${slotLabel(step.time)}`;

  if (step.name === 'confirm') {
    if (!upcomingDates(barber.today).includes(step.date)) return askHour(service, step.date, 0);
    const { slots } = await source.slots(input.externalRef, step.date);
    if (!slots.some((slot) => slot.time === step.time)) return askHour(service, step.date, 0, taken);
    return buttons(barber.name, `Revisa tu cita con ${barber.name}:\n${summary}\n\n¿La reservo?`, [
      [tap.book(service.id, step.date, step.time), 'Sí, reservar'],
      [tap.hours(service.id, step.date), 'Cambiar hora'],
      [tap.start(), 'Empezar de nuevo'],
    ]);
  }

  try {
    const name = input.name.trim();
    const booking = await source.book({
      externalRef: input.externalRef,
      serviceId: service.id,
      date: step.date,
      time: step.time,
      clientName: name.length >= 2 ? name.slice(0, 120) : fallbackName,
      clientPhone: `+${input.sender.replace(/\D/g, '')}`,
      // One WhatsApp message is one confirmation: a redelivery repeats the id, a later booking does not.
      requestId: `wa-${createHash('sha256').update(input.eventId).digest('hex').slice(0, 40)}`,
    });
    if (booking.status === 'CANCELLED') return askHour(service, step.date, 0, taken);
    if (!booking.replayed) void source.tellBarber(barber.id, barber.email, booking.id);
    if (booking.requiredAmount && booking.paymentStatus !== 'VERIFIED') {
      return reply(
        'text',
        barber.name,
        `Te aparté la hora con ${barber.name}:\n${summary}\n\nPara confirmarla falta el pago de ${money(booking.requiredAmount, catalog.currency)}. Escríbele por aquí para coordinarlo.`,
      );
    }
    return reply('text', barber.name, `Listo, tu cita con ${barber.name} quedó reservada:\n${summary}\n\n¡Te esperamos!`);
  } catch (error) {
    if (error instanceof ChatBookingError && error.status === 409) return askHour(service, step.date, 0, taken);
    throw error;
  }
}

export function acceptMenu(body: unknown) {
  const read = (key: string) => {
    const value = (body as Record<string, unknown> | null)?.[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const payload = (body as { payload?: any } | null)?.payload;
  const value = payload?.entry?.[0]?.changes?.[0]?.value;
  const input: MenuInput = {
    externalRef: read('external_ref'),
    text: read('text'),
    sender: read('sender'),
    eventId: read('event_id'),
    name: typeof value?.contacts?.[0]?.profile?.name === 'string' ? value.contacts[0].profile.name : '',
  };
  const digits = input.sender.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15 || !input.eventId) {
    throw new ChatBookingError(400, 'Falta el remitente o el mensaje.');
  }
  // A reaction is not a question: answering it would send a menu for every 👍.
  const silent = value?.messages?.[0]?.type === 'reaction';
  return { input, silent };
}

export const silence: MenuReply = reply('none', '', '');

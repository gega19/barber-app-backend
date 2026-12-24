import prisma from '../config/prisma';
import availability from './barber-availability.service';
import countryConfig from './country-config.service';
import notificationService from './notification.service';
import fcmTokens from './fcm-token.service';
import { isFirebaseInitialized } from '../config/firebase-admin';
import { appointmentStorageYmd, endOfUtcDay, getAppointmentDateTimeInTz, getTodayYmdInTimezone, parseYmdAsUtcDate } from '../utils/timezone';
import { formatInTimeZone } from 'date-fns-tz';
import { emitToBarberRoom } from '../socket/socket.server';
import { AppointmentUpdatedData } from '../socket/socket.types';
import { lastsUntil } from './loyalty-rules';

export class RetentionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function referenceImage(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 2048) throw new RetentionError(400, 'Imagen de referencia inválida');
  if (value.startsWith('/uploads/') && !value.includes('..')) return value;
  try { if (new URL(value).protocol === 'https:') return value; } catch (_) { /* invalid URL */ }
  throw new RetentionError(400, 'La imagen de referencia debe ser una imagen subida o un enlace HTTPS');
}
const active = ['PENDING', 'CONFIRMED'];

class RetentionService {
  async listPreferences(userId: string, search?: string) {
    const barbers = await prisma.barber.findMany({
      where: search === undefined
        ? { OR: [{ cutPreferences: { some: { userId } } }, { appointments: { some: { userId } } }] }
        : { name: { contains: search.trim().slice(0, 100), mode: 'insensitive' } },
      select: { id: true, name: true, location: true, cutPreferences: { where: { userId }, select: { intervalDays: true, notes: true, referenceImageUrl: true } } },
      orderBy: { name: 'asc' }, take: 50,
    });
    return barbers.map(({ cutPreferences, ...barber }) => ({ ...barber, preference: cutPreferences[0] ?? null }));
  }

  async preferences(userId: string, barberId: string) {
    if (!await prisma.barber.findUnique({ where: { id: barberId }, select: { id: true } })) throw new RetentionError(404, 'Barbero no encontrado');
    return await prisma.cutPreference.findUnique({ where: { userId_barberId: { userId, barberId } } })
      ?? { notes: '', referenceImageUrl: null, intervalDays: null, nextReminderAt: null };
  }

  async savePreferences(userId: string, barberId: string, input: Record<string, unknown>) {
    await this.preferences(userId, barberId);
    if (typeof input.notes !== 'string' || input.notes.length > 1000) throw new RetentionError(400, 'Las preferencias deben tener como máximo 1000 caracteres');
    const days = input.intervalDays == null ? null : Number(input.intervalDays);
    if (days !== null && (!Number.isInteger(days) || days < 7 || days > 90)) throw new RetentionError(400, 'El recordatorio debe estar entre 7 y 90 días');
    const data = { notes: input.notes.trim(), referenceImageUrl: referenceImage(input.referenceImageUrl), intervalDays: days };
    await prisma.cutPreference.upsert({ where: { userId_barberId: { userId, barberId } }, create: { userId, barberId, ...data }, update: data });
    await this.scheduleNextCut(userId, barberId);
    return this.preferences(userId, barberId);
  }

  async scheduleNextCut(userId: string, barberId: string) {
    const preference = await prisma.cutPreference.findUnique({ where: { userId_barberId: { userId, barberId } } });
    if (!preference) return;
    const latest = await prisma.appointment.findFirst({ where: { userId, barberId, status: 'COMPLETED' }, orderBy: [{ date: 'desc' }, { time: 'desc' }], include: { barber: { select: { country: true } } } });
    let nextReminderAt: Date | null = null;
    if (preference.intervalDays && latest) {
      const target = new Date(latest.date);
      target.setUTCDate(target.getUTCDate() + preference.intervalDays);
      nextReminderAt = getAppointmentDateTimeInTz(target, '10:00', await countryConfig.getTimezone(latest.barber.country));
    }
    // Changing notes alone must not re-send a reminder that was already delivered.
    const changed = preference.nextReminderAt?.getTime() !== nextReminderAt?.getTime();
    await prisma.cutPreference.update({ where: { id: preference.id }, data: { nextReminderAt, ...(changed || !preference.intervalDays ? { lastReminderSentAt: null } : {}) } });
  }

  async home(userId: string) {
    const lastAppointment = await prisma.appointment.findFirst({ where: { userId, status: 'COMPLETED' }, orderBy: [{ date: 'desc' }, { time: 'desc' }], select: { id: true, barberId: true, serviceId: true, barber: { select: { name: true } }, service: { select: { name: true } } } });
    const due = await prisma.cutPreference.findMany({ where: { userId, intervalDays: { not: null }, nextReminderAt: { lte: new Date() } }, include: { barber: { select: { name: true, country: true } } }, orderBy: { nextReminderAt: 'asc' }, take: 5 });
    const reminders = [];
    for (const item of due) {
      if (!await this.hasUpcoming(userId, item.barberId, item.barber.country)) reminders.push({ barberId: item.barberId, barberName: item.barber.name, dueAt: item.nextReminderAt });
    }
    return { lastAppointment, reminders };
  }

  private async hasUpcoming(userId: string, barberId: string, country: string | null) {
    const timezone = await countryConfig.getTimezone(country);
    const today = parseYmdAsUtcDate(getTodayYmdInTimezone(timezone))!;
    const appointments = await prisma.appointment.findMany({ where: { userId, barberId, status: { in: active }, date: { gte: today } }, select: { date: true, time: true } });
    return appointments.some(item => getAppointmentDateTimeInTz(item.date, item.time, timezone).getTime() > Date.now());
  }

  async sendDueReminders() {
    // Keep due reminders visible in-app even without a configured push provider.
    if (!isFirebaseInitialized()) return;
    const items = await prisma.cutPreference.findMany({ where: { intervalDays: { not: null }, nextReminderAt: { lte: new Date() }, lastReminderSentAt: null }, include: { barber: { select: { name: true, country: true } } }, take: 50 });
    for (const item of items) {
      if (await this.hasUpcoming(item.userId, item.barberId, item.barber.country)) continue;
      const tokens = await fcmTokens.getUserTokens(item.userId);
      if (!tokens.length) continue;
      const claimedAt = new Date();
      const claim = await prisma.cutPreference.updateMany({ where: { id: item.id, lastReminderSentAt: null, nextReminderAt: item.nextReminderAt }, data: { lastReminderSentAt: claimedAt } });
      if (!claim.count) continue;
      try {
        const delivered = await Promise.all(tokens.map(token => notificationService.sendNotificationToToken(token, { title: '¿Listo para tu próximo corte?', body: `Ya puedes volver a reservar con ${item.barber.name}.`, data: { type: 'next_cut_reminder', barberId: item.barberId } })));
        if (!delivered.some(Boolean)) throw new Error('No push delivery succeeded');
      } catch (error) {
        await prisma.cutPreference.updateMany({ where: { id: item.id, nextReminderAt: item.nextReminderAt, lastReminderSentAt: claimedAt }, data: { lastReminderSentAt: null } });
      }
    }
  }

  async reschedule(id: string, actorId: string, dateYmd: string, time: string) {
    const date = parseYmdAsUtcDate(dateYmd);
    if (!date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new RetentionError(400, 'Selecciona una fecha y una hora válidas');
    let rescheduled = false;
    const changed = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "appointments" WHERE "id" = ${id} FOR UPDATE`;
      const appointment = await tx.appointment.findUnique({ where: { id }, include: { barber: { select: { email: true, country: true } }, loyaltyReward: { select: { expiresAt: true } } } });
      if (!appointment) throw new RetentionError(404, 'Cita no encontrada');
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      if (!actor || (appointment.userId !== actorId && appointment.barber.email !== actor.email && actor.role !== 'ADMIN')) throw new RetentionError(403, 'No tienes permiso para cambiar esta cita');
      if (!active.includes(appointment.status)) throw new RetentionError(409, 'Solo puedes reprogramar citas pendientes o confirmadas');
      const timezone = await countryConfig.getTimezone(appointment.barber.country);
      if (getAppointmentDateTimeInTz(appointment.date, appointment.time, timezone).getTime() <= Date.now()) throw new RetentionError(409, 'Esta cita ya pasó y no se puede reprogramar');
      if (getAppointmentDateTimeInTz(date, time, timezone).getTime() <= Date.now()) throw new RetentionError(400, 'Elige un horario futuro');
      if (appointmentStorageYmd(appointment.date) === dateYmd && appointment.time === time) return appointment;
      if (appointment.loyaltyReward && !lastsUntil(appointment.loyaltyReward, date)) throw new RetentionError(409, 'Esta cita usa un premio que vence antes de esa fecha. Elige un día más cercano.');
      const slots = await availability.getAvailableSlots(appointment.barberId, date);
      if (!slots.includes(time)) throw new RetentionError(409, 'Ese horario ya no está disponible. Tu cita original sigue reservada.');
      rescheduled = true;
      await tx.appointmentReschedule.create({ data: { appointmentId: id, actorId, previousDate: appointment.date, previousTime: appointment.time, newDate: date, newTime: time } });
      return tx.appointment.update({ where: { id }, data: { date, time, status: 'PENDING', reminder24hSentAt: null, reminder1hSentAt: null } });
    });
    if (!rescheduled) return { id: changed.id, dateYmd: appointmentStorageYmd(changed.date), time: changed.time, status: changed.status };
    const event = await prisma.appointment.findUnique({ where: { id }, include: { service: true, barber: true, user: { select: { id: true, name: true, email: true, phone: true, avatar: true, avatarSeed: true } } } });
    if (event) {
      try {
        emitToBarberRoom(changed.barberId, 'appointment:updated', {
          ...event, userId: event.userId ?? '', serviceId: event.serviceId ?? undefined,
          client: event.user ?? { id: 'guest', name: event.clientName ?? 'Invitado', email: '' },
        } as AppointmentUpdatedData);
      } catch (_) { /* The persisted update remains valid when realtime is unavailable. */ }
      setImmediate(async () => {
        try {
        const recipient = event.userId === actorId
          ? (await prisma.user.findUnique({ where: { email: event.barber.email }, select: { id: true } }))?.id
          : event.userId;
        if (recipient) await notificationService.sendNotificationToUser(recipient, {
          title: 'Cita reprogramada', body: `La cita cambió al ${dateYmd} a las ${time}.`, data: { type: 'appointment_updated', appointmentId: id },
        });
        } catch (_) { console.warn('Unable to deliver reschedule notification; appointment remains saved.'); }
      });
    }
    return { id: changed.id, dateYmd: appointmentStorageYmd(changed.date), time: changed.time, status: changed.status };
  }

  async agenda(userId: string, barberId: string, requestedDate?: string) {
    const [user, barber] = await Promise.all([prisma.user.findUnique({ where: { id: userId } }), prisma.barber.findUnique({ where: { id: barberId }, include: { priceCurrency: true } })]);
    if (!barber) throw new RetentionError(404, 'Barbero no encontrado');
    if (!user || (user.email !== barber.email && user.role !== 'ADMIN')) throw new RetentionError(403, 'Solo puedes consultar tu propia agenda');
    const timezone = await countryConfig.getTimezone(barber.country);
    const today = getTodayYmdInTimezone(timezone);
    const dateYmd = requestedDate ?? today;
    const date = parseYmdAsUtcDate(dateYmd);
    if (!date) throw new RetentionError(400, 'Fecha inválida');
    const [appointments, slots, country] = await Promise.all([
      prisma.appointment.findMany({ where: { barberId, date: { gte: date, lte: endOfUtcDay(date) } }, include: { user: { select: { name: true } }, service: { select: { name: true } } }, orderBy: { time: 'asc' } }),
      availability.getAvailableSlots(barberId, date),
      prisma.countryConfig.findUnique({ where: { code: barber.country ?? 'VE' } }),
    ]);
    const nowTime = formatInTimeZone(new Date(), timezone, 'HH:mm');
    return { date: dateYmd, today, nowTime, timezone, currencySymbol: barber.priceCurrency?.symbol ?? country?.currencySymbol ?? '$',
      slots, appointments: appointments.map(item => ({ id: item.id, time: item.time, status: item.status, clientName: item.user?.name ?? item.clientName ?? 'Invitado', serviceName: item.service?.name ?? 'Servicio general', notes: item.notes, referenceImageUrl: item.referenceImageUrl,
        userId: item.userId, clientPhone: item.clientPhone, totalPrice: item.totalPrice, rewardLabel: item.rewardLabel })),
      nextAppointmentId: appointments.find(item => active.includes(item.status) && (dateYmd > today || dateYmd === today && item.time >= nowTime))?.id ?? null };
  }
}
export default new RetentionService();

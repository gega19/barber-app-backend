import cron from 'node-cron';
import retentionService from './retention.service';
import prisma from '../config/prisma';
import notificationService from './notification.service';
import countryConfigService from './country-config.service';
import { getAppointmentDateTimeInTz } from '../utils/timezone';

export class ReminderScheduler {
  public start() {
    // Corre cada 5 minutos (balance ideal entre precisión y rendimiento)
    cron.schedule('*/5 * * * *', async () => {
      console.log('[Reminder] Checking upcoming appointments...');
      await this.checkAndSendReminders();
      await retentionService.sendDueReminders();
    });
  }

  public async checkAndSendReminders() {
    try {
      const now = new Date(); // Momento absoluto UTC
      const nowMs = now.getTime();

      // Ventana amplia UTC (margen TZ / límites de día) para no perder citas al filtrar por date almacenada
      const rangeStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      rangeStart.setUTCDate(rangeStart.getUTCDate() - 1);
      const rangeEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      rangeEnd.setUTCDate(rangeEnd.getUTCDate() + 4);

      const appointments = await prisma.appointment.findMany({
        where: {
          status: { in: ['PENDING', 'CONFIRMED'] },
          userId: { not: null },
          date: { gte: rangeStart, lte: rangeEnd },
          OR: [
            { reminder24hSentAt: null },
            { reminder1hSentAt: null },
          ],
        },
        include: {
          barber: { select: { id: true, name: true, country: true } },
        },
      });

      for (const apt of appointments) {
        // Resolver la timezone según el país del barbero
        const timezone = await countryConfigService.getTimezone(apt.barber.country);

        // Hora absoluta (UTC) de la cita en la timezone del barbero
        const aptDateUTC = getAppointmentDateTimeInTz(apt.date, apt.time, timezone);
        const diffMs = aptDateUTC.getTime() - nowMs;
        const diffHours = diffMs / (1000 * 60 * 60);

        // Ya pasó la hora de la cita
        if (diffHours < 0) continue;

        // Ventana de 24 horas: si faltan entre 23 y 25 horas
        if (diffHours > 23 && diffHours <= 25 && !apt.reminder24hSentAt) {
          console.log(`[Reminder] Sending 24h reminder for ${apt.id} (TZ: ${timezone})`);
          await this.sendReminder(apt.id, apt.userId!, apt.barber.name, apt.date, apt.time, 24);
          await prisma.appointment.update({
            where: { id: apt.id },
            data: { reminder24hSentAt: new Date() },
          });
        }

        // Ventana de 1 hora: si faltan entre 0 y 1.25 horas
        if (diffHours > 0 && diffHours <= 1.25 && !apt.reminder1hSentAt) {
          console.log(`[Reminder] Sending 1h reminder for ${apt.id} (TZ: ${timezone})`);
          await this.sendReminder(apt.id, apt.userId!, apt.barber.name, apt.date, apt.time, 1);
          await prisma.appointment.update({
            where: { id: apt.id },
            data: { reminder1hSentAt: new Date() },
          });
        }
      }
    } catch (error) {
      console.error('[Reminder] Error checking appointments:', error);
    }
  }

  private async sendReminder(
    appointmentId: string,
    userId: string,
    barberName: string,
    date: Date,
    time: string,
    hoursRemaining: number,
  ) {
    const timeText = hoursRemaining === 24 ? 'mañana' : 'en 1 hora';
    await notificationService.sendNotificationToUser(userId, {
      title: `Recordatorio de cita 🕒`,
      body: `Tienes una cita ${timeText} con ${barberName} a las ${time}.`,
      data: {
        type: 'appointment_reminder',
        appointmentId,
      },
    });
  }

  // Método manual para testing desde el backoffice
  public async sendTestReminder(appointmentId: string) {
    const apt = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { barber: { select: { name: true } } },
    });

    if (!apt || !apt.userId) throw new Error('Appointment not found or has no user');

    await notificationService.sendNotificationToUser(apt.userId, {
      title: `Recordatorio de cita (Prueba) 🕒`,
      body: `Esta es una prueba del recordatorio para tu cita con ${apt.barber.name} a las ${apt.time}.`,
      data: {
        type: 'appointment_reminder',
        appointmentId: apt.id,
      },
    });
  }
}

export default new ReminderScheduler();

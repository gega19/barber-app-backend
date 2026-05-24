import { PrismaClient } from '@prisma/client';
import { addHours, format, startOfDay } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import reminderScheduler from './src/services/reminder.scheduler';

const prisma = new PrismaClient();
const BARBER_EMAIL = 'seed.mc.co.b1.2@example.com';
const TIMEZONE = 'America/Bogota';
const MARKER = 'REMINDER_SMOKE_TEST';

async function main() {
  try {
    const barber = await prisma.user.findUnique({ where: { email: BARBER_EMAIL } });
    if (!barber) throw new Error('Barber not found');

    const client = await prisma.user.findFirst({ where: { role: 'USER' } });
    if (!client) throw new Error('Client user not found');

    const service = await prisma.service.findFirst({ where: { barberId: barber.id } });
    if (!service) throw new Error('Service not found for barber');

    const now = new Date();
    const nowInBogota = toZonedTime(now, TIMEZONE);

    const target24h = addHours(nowInBogota, 24.5);
    const date24h = startOfDay(target24h);
    const time24h = format(target24h, 'HH:mm');

    const target1h = addHours(nowInBogota, 1.1);
    const date1h = startOfDay(target1h);
    const time1h = format(target1h, 'HH:mm');

    console.log('Creating 24h appointment:', { date24h, time24h });
    const appt24h = await prisma.appointment.create({
      data: {
        userId: client.id,
        barberId: barber.id,
        serviceId: service.id,
        date: date24h,
        time: time24h,
        totalPrice: 10,
        status: 'CONFIRMED',
        notes: MARKER,
        reminder24hSentAt: null,
        reminder1hSentAt: null,
      }
    });

    console.log('Creating 1h appointment:', { date1h, time1h });
    const appt1h = await prisma.appointment.create({
      data: {
        userId: client.id,
        barberId: barber.id,
        serviceId: service.id,
        date: date1h,
        time: time1h,
        totalPrice: 10,
        status: 'CONFIRMED',
        notes: MARKER,
        reminder24hSentAt: null,
        reminder1hSentAt: null,
      }
    });

    console.log('Appointments created. Running scheduler...');
    await reminderScheduler.checkAndSendReminders();

    const updatedAppt24h = await prisma.appointment.findUnique({ where: { id: appt24h.id } });
    const updatedAppt1h = await prisma.appointment.findUnique({ where: { id: appt1h.id } });

    const results = {
      currentTime: now.toISOString(),
      currentTimeBogota: format(nowInBogota, 'yyyy-MM-dd HH:mm:ss'),
      appt24h: {
        id: updatedAppt24h?.id,
        scheduled: { date: updatedAppt24h?.date, time: updatedAppt24h?.time },
        reminder24hSentAt: updatedAppt24h?.reminder24hSentAt,
        reminder1hSentAt: updatedAppt24h?.reminder1hSentAt,
      },
      appt1h: {
        id: updatedAppt1h?.id,
        scheduled: { date: updatedAppt1h?.date, time: updatedAppt1h?.time },
        reminder24hSentAt: updatedAppt1h?.reminder24hSentAt,
        reminder1hSentAt: updatedAppt1h?.reminder1hSentAt,
      }
    };
    console.log(JSON.stringify(results, null, 2));

    await prisma.appointment.deleteMany({ where: { notes: MARKER } });
    console.log('Cleanup complete.');

  } catch (error) {
    console.error('Test failed:', error);
    await prisma.appointment.deleteMany({ where: { notes: MARKER } });
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();

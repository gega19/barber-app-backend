import { PrismaClient } from '@prisma/client';
import countryConfigService from './src/services/country-config.service';
import { getAppointmentDateTimeInTz } from './src/utils/timezone';

const prisma = new PrismaClient();

async function checkReminders() {
  try {
    const appointments = await prisma.appointment.findMany({
      include: {
        barber: true,
        user: true,
      },
      orderBy: {
        createdAt: 'desc'
      },
      take: 10
    });

    console.log(`\nFound ${appointments.length} recent active appointments:`);
    
    for (const apt of appointments) {
      console.log(`\n--- Appointment ID: ${apt.id} ---`);
      console.log(`Barber: ${apt.barber?.name}`);
      console.log(`Client: ${apt.user?.name || apt.clientName} (${apt.user?.email || apt.clientPhone})`);
      console.log(`Date: ${apt.date.toISOString().split('T')[0]}`);
      console.log(`Time: ${apt.time}`);
      console.log(`Status: ${apt.status}`);
      console.log(`Reminder 24h Sent At: ${apt.reminder24hSentAt ? apt.reminder24hSentAt.toISOString() : 'NULL'}`);
      console.log(`Reminder 1h Sent At: ${apt.reminder1hSentAt ? apt.reminder1hSentAt.toISOString() : 'NULL'}`);

      const tz = await countryConfigService.getTimezone(apt.barber?.country);
      const aptDateUTC = getAppointmentDateTimeInTz(apt.date, apt.time, tz);
      console.log(`Barber TZ: ${tz}`);

      const now = new Date();
      const diffMs = aptDateUTC.getTime() - now.getTime();
      const diffHours = diffMs / (1000 * 60 * 60);
      
      console.log(`Time remaining: ${diffHours.toFixed(2)} hours`);
    }

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await prisma.$disconnect();
  }
}

checkReminders();

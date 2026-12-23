import prisma from '../config/prisma';
import { appointmentStorageYmd, startOfUtcDay } from '../utils/timezone';

function getUtcMonthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getCurrentUtcMonth(monthOffset = 0): Date {
  return new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + monthOffset, 1, 0, 0, 0, 0));
}

export interface DashboardStats {
  totalUsers: number;
  totalAppointments: number;
  totalBarbers: number;
  totalRevenue: number;
  revenueByCurrency: Array<{ currencyCode: string; amount: number }>;
  pendingAppointments: number;
  averageRating: number;
}

class StatsService {
  async getDashboardStats(): Promise<DashboardStats> {
    // Get total users
    const totalUsers = await prisma.user.count();

    // Get total barbers (users with barber profile)
    const totalBarbers = await prisma.barber.count();

    // Get total appointments
    const totalAppointments = await prisma.appointment.count();

    // Get pending appointments
    const pendingAppointments = await prisma.appointment.count({
      where: {
        status: 'PENDING',
      },
    });

    // Get completed appointments with barber price to calculate revenue
    const completedAppointments = await prisma.appointment.findMany({
      where: {
        status: 'COMPLETED',
      },
      include: {
        service: { select: { price: true } },
        barber: {
          select: {
            price: true,
            priceCurrencyCode: true,
            country: true,
          },
        },
      },
    });

    // Calculate total revenue from completed appointments
    const totalRevenue = completedAppointments.reduce((sum, appointment) => {
      return sum + (appointment.totalPrice ?? appointment.service?.price ?? appointment.barber?.price ?? 0);
    }, 0);

    const countries = await prisma.countryConfig.findMany({ select: { code: true, currency: true } });
    const currencyByCountry = new Map(countries.map(country => [country.code, country.currency]));
    const totals = new Map<string, number>();
    for (const appointment of completedAppointments) {
      const currency = appointment.barber.priceCurrencyCode || currencyByCountry.get(appointment.barber.country || 'VE') || 'USD';
      const amount = appointment.totalPrice ?? appointment.service?.price ?? appointment.barber.price ?? 0;
      totals.set(currency, (totals.get(currency) || 0) + amount);
    }
    const revenueByCurrency = Array.from(totals, ([currencyCode, amount]) => ({
      currencyCode, amount: Math.round(amount * 100) / 100,
    })).sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));

    // Get average rating from reviews table
    // First, get all reviews (rating is Int, not nullable)
    const reviews = await prisma.review.findMany({
      select: {
        rating: true,
      },
    });

    // Calculate average rating from reviews
    let averageRating = 0;
    if (reviews.length > 0) {
      const sumRatings = reviews.reduce((sum, review) => sum + review.rating, 0);
      averageRating = sumRatings / reviews.length;
    } else {
      // Fallback: try to get from barber.rating if no reviews
      // Get all barbers with rating > 0
      const barbersWithRating = await prisma.barber.findMany({
        where: {
          rating: {
            gt: 0,
          },
        },
        select: {
          rating: true,
        },
      });

      if (barbersWithRating.length > 0) {
        averageRating = barbersWithRating.reduce((sum, barber) => sum + barber.rating, 0) / barbersWithRating.length;
      }
    }

    return {
      totalUsers,
      totalAppointments,
      totalBarbers,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      revenueByCurrency,
      pendingAppointments,
      averageRating: Math.round(averageRating * 10) / 10, // Round to 1 decimal
    };
  }

  /**
   * Obtiene estadísticas de citas por mes (últimos 6 meses)
   */
  async getAppointmentsByMonth(): Promise<Array<{ month: string; count: number }>> {
    const sixMonthsAgo = getCurrentUtcMonth(-5);

    const appointments = await prisma.appointment.findMany({
      where: {
        date: {
          gte: sixMonthsAgo,
        },
      },
      select: {
        date: true,
      },
    });

    // Agrupar por mes
    const monthMap = new Map<string, number>();
    const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    appointments.forEach((appointment) => {
      const monthKey = getUtcMonthKey(appointment.date);
      monthMap.set(monthKey, (monthMap.get(monthKey) || 0) + 1);
    });

    // Generar los últimos 6 meses
    const result: Array<{ month: string; count: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const date = getCurrentUtcMonth(-i);
      const monthKey = getUtcMonthKey(date);
      const monthName = monthNames[date.getUTCMonth()];
      result.push({
        month: `${monthName} ${date.getUTCFullYear()}`,
        count: monthMap.get(monthKey) || 0,
      });
    }

    return result;
  }

  /**
   * Obtiene ingresos por mes (últimos 6 meses)
   */
  async getRevenueByMonth(): Promise<Array<{ month: string; revenue: number }>> {
    const sixMonthsAgo = getCurrentUtcMonth(-5);

    const completedAppointments = await prisma.appointment.findMany({
      where: {
        status: 'COMPLETED',
        date: {
          gte: sixMonthsAgo,
        },
      },
      include: {
        service: { select: { price: true } },
        barber: {
          select: {
            price: true,
          },
        },
      },
    });

    // Agrupar por mes
    const monthMap = new Map<string, number>();
    const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    completedAppointments.forEach((appointment) => {
      const monthKey = getUtcMonthKey(appointment.date);
      const revenue = appointment.totalPrice ?? appointment.service?.price ?? appointment.barber?.price ?? 0;
      monthMap.set(monthKey, (monthMap.get(monthKey) || 0) + revenue);
    });

    // Generar los últimos 6 meses
    const result: Array<{ month: string; revenue: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const date = getCurrentUtcMonth(-i);
      const monthKey = getUtcMonthKey(date);
      const monthName = monthNames[date.getUTCMonth()];
      result.push({
        month: `${monthName} ${date.getUTCFullYear()}`,
        revenue: Math.round((monthMap.get(monthKey) || 0) * 100) / 100,
      });
    }

    return result;
  }

  /**
   * Obtiene distribución de citas por estado
   */
  async getAppointmentsByStatus(): Promise<Array<{ status: string; count: number }>> {
    const statuses = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];
    const result = await Promise.all(
      statuses.map(async (status) => {
        const count = await prisma.appointment.count({
          where: { status },
        });
        return { status, count };
      })
    );

    return result;
  }
}

export default new StatsService();


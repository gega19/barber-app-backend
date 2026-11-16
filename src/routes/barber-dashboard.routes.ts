import { Router } from 'express';
import barberDashboardController from '../controllers/barber-dashboard.controller';
import { authenticate } from '../middleware/auth.middleware';
import prisma from '../config/prisma';

const router = Router();
router.use(authenticate);
router.param('barberId', async (req, res, next, barberId: string) => {
  try {
    const [user, barber] = await Promise.all([
      prisma.user.findUnique({ where: { id: req.user!.userId }, select: { email: true, role: true } }),
      prisma.barber.findUnique({ where: { id: barberId }, select: { email: true } }),
    ]);
    if (!barber) { res.status(404).json({ success: false, message: 'Barbero no encontrado' }); return; }
    if (!user || user.role !== 'ADMIN' && user.email !== barber.email) {
      res.status(403).json({ success: false, message: 'Solo puedes consultar tu propio panel' }); return;
    }
    next();
  } catch (_) { res.status(500).json({ success: false, message: 'No pudimos comprobar el acceso al panel' }); }
});

// All dashboard routes require authentication
// The barberId is validated by the middleware chain

router.get(
  '/:barberId/daily',
  barberDashboardController.getDailySummary.bind(barberDashboardController),
);

router.get(
  '/:barberId/monthly',
  barberDashboardController.getMonthlySummary.bind(barberDashboardController),
);

router.get(
  '/:barberId/revenue-chart',
  barberDashboardController.getRevenueChart.bind(barberDashboardController),
);

router.get(
  '/:barberId/top-services',
  barberDashboardController.getTopServices.bind(barberDashboardController),
);

router.get(
  '/:barberId/clients',
  barberDashboardController.getClientStats.bind(barberDashboardController),
);

router.get(
  '/:barberId/promotions',
  barberDashboardController.getPromotionStats.bind(barberDashboardController),
);

router.get(
  '/:barberId/profile-views',
  barberDashboardController.getProfileViews.bind(barberDashboardController),
);

router.get(
  '/:barberId/peak-hours',
  barberDashboardController.getPeakHours.bind(barberDashboardController),
);

router.get(
  '/:barberId/rating-trend',
  barberDashboardController.getRatingTrend.bind(barberDashboardController),
);

router.get(
  '/:barberId/payment-methods',
  barberDashboardController.getRevenueByPaymentMethod.bind(barberDashboardController),
);

router.get(
  '/:barberId/reviews/distribution',
  barberDashboardController.getReviewDistribution.bind(barberDashboardController),
);

router.get(
  '/:barberId/revenue-by-weekday',
  barberDashboardController.getRevenueByDayOfWeek.bind(barberDashboardController),
);

export default router;

import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/role.middleware';
import barberPaymentOptionController from '../controllers/barber-payment-option.controller';

const router = Router();

router.get('/templates/:barberId', authenticate, requireRole('ADMIN', 'BARBER'), barberPaymentOptionController.getTemplates.bind(barberPaymentOptionController));
router.get('/:barberId', authenticate, requireRole('ADMIN', 'BARBER'), barberPaymentOptionController.getByBarber.bind(barberPaymentOptionController));
router.post('/', authenticate, requireRole('ADMIN', 'BARBER'), barberPaymentOptionController.create.bind(barberPaymentOptionController));
router.put('/:id', authenticate, requireRole('ADMIN', 'BARBER'), barberPaymentOptionController.update.bind(barberPaymentOptionController));
router.patch('/:id/enabled', authenticate, requireRole('ADMIN', 'BARBER'), barberPaymentOptionController.setEnabled.bind(barberPaymentOptionController));
router.delete('/:id', authenticate, requireRole('ADMIN', 'BARBER'), barberPaymentOptionController.delete.bind(barberPaymentOptionController));

export default router;
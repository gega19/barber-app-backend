import { Router } from 'express';
import * as booking from '../controllers/pulbot-booking.controller';
import * as payment from '../controllers/pulbot-payment.controller';

const router = Router();
router.get('/profile', booking.profile);
router.get('/services', booking.services);
router.get('/slots', booking.slots);
router.post('/menu', booking.menu);
router.post('/bookings', booking.book);
router.post('/payments', payment.receive);
export default router;

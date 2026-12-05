import { Router } from 'express';
import * as booking from '../controllers/pulbot-booking.controller';

const router = Router();
router.get('/services', booking.services);
router.get('/slots', booking.slots);
router.post('/bookings', booking.book);
export default router;

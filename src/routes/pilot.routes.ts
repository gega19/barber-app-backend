import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/role.middleware';
import * as pilot from '../controllers/pilot.controller';

const router = Router();
router.use(authenticate);
router.get('/me', pilot.getMyFeatures);
router.use('/admin', requireRole('ADMIN'));
router.get('/admin', pilot.getAdmin);
router.get('/admin/history/:version', pilot.getRevision);
router.post('/admin/:action', pilot.updatePolicy);
export default router;

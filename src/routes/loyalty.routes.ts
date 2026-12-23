import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { retentionHandler } from './retention.routes';
import * as loyalty from '../services/loyalty.service';

const router = Router();
router.get('/public/:barberId', retentionHandler((req) => loyalty.publicProgram(req.params.barberId)));
router.use(authenticate);
router.get('/mine', retentionHandler((req) => loyalty.myLoyalty(req.user!.userId, typeof req.query.barberId === 'string' ? req.query.barberId : undefined)));
router.get('/program', retentionHandler((req) => loyalty.getProgram(req.user!.userId)));
router.put('/program', retentionHandler((req) => loyalty.saveProgram(req.user!.userId, req.body ?? {})));
router.get('/clients', retentionHandler((req) => loyalty.listClients(req.user!.userId)));
router.post('/cards', retentionHandler((req) => loyalty.giveCard(req.user!.userId, req.body ?? {})));
export default router;

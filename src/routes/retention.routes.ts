import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import service, { RetentionError } from '../services/retention.service';

export function retentionHandler(action: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response): Promise<void> => {
    try { res.json({ success: true, data: await action(req) }); }
    catch (error) {
      const conflict = (error as { code?: string })?.code === 'P2002';
      const status = error instanceof RetentionError ? error.status : conflict ? 409 : 500;
      res.status(status).json({ success: false, message: conflict ? 'Ese horario ya está reservado. Tu cita original sigue intacta.' : error instanceof RetentionError ? error.message : 'No pudimos completar la operación. Intenta nuevamente.' });
    }
  };
}
const router = Router();
router.use(authenticate);
router.get('/home', retentionHandler(req => service.home(req.user!.userId)));
router.get('/preferences', retentionHandler(req => service.listPreferences(req.user!.userId, typeof req.query.search === 'string' ? req.query.search : undefined)));
router.get('/preferences/:barberId', retentionHandler(req => service.preferences(req.user!.userId, req.params.barberId)));
router.put('/preferences/:barberId', retentionHandler(req => service.savePreferences(req.user!.userId, req.params.barberId, req.body ?? {})));
router.get('/agenda/:barberId', retentionHandler(req => service.agenda(req.user!.userId, req.params.barberId, typeof req.query.date === 'string' ? req.query.date : undefined)));
export default router;

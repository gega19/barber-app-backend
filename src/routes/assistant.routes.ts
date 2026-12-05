import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import * as assistant from '../controllers/assistant.controller';

const router = Router();
router.get('/whatsapp/return', assistant.completeWhatsapp);
router.use(authenticate);
router.get('/', assistant.getAssistant);
router.put('/features/:key', assistant.setFeature);
router.put('/collection', assistant.setCollection);
router.put('/greeting', assistant.setGreeting);
router.post('/whatsapp', assistant.beginWhatsapp);
export default router;

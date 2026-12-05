import { Request, Response } from 'express';
import { pulbotInboundStatus } from '../services/chat-booking';

export function authorizePulbot(req: Request, res: Response) {
  const access = pulbotInboundStatus(req.header('x-api-key'));
  if (access === 'open') return true;
  res.status(access === 'unconfigured' ? 503 : 401).json({
    message: access === 'unconfigured'
      ? 'La conexión con Pulbot no está configurada.'
      : 'No se pudo autorizar la consulta.',
  });
  return false;
}

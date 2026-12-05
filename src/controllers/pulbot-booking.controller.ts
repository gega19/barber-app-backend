import { Request, Response } from 'express';
import { ChatBookingError, createChatBooking, listChatServices, listChatSlots, pulbotInboundStatus } from '../services/chat-booking';

export function authorizePulbot(req: Request, res: Response): boolean {
  const access = pulbotInboundStatus(req.header('x-api-key'));
  if (access === 'open') return true;
  res.status(access === 'unconfigured' ? 503 : 401).json({
    message: access === 'unconfigured'
      ? 'La conexión con Pulbot no está configurada.'
      : 'No se pudo autorizar la consulta.',
  });
  return false;
}

function fail(res: Response, error: unknown) {
  if (error instanceof ChatBookingError) {
    res.status(error.status).json({ message: error.message });
    return;
  }
  res.status(500).json({ message: 'No se pudo completar la reserva.' });
}

export async function services(req: Request, res: Response) {
  if (!authorizePulbot(req, res)) return;
  try {
    res.json(await listChatServices(String(req.query.external_ref || '')));
  } catch (error) {
    fail(res, error);
  }
}

export async function slots(req: Request, res: Response) {
  if (!authorizePulbot(req, res)) return;
  try {
    res.json(await listChatSlots(String(req.query.external_ref || ''), String(req.query.date || '')));
  } catch (error) {
    fail(res, error);
  }
}

export async function book(req: Request, res: Response) {
  if (!authorizePulbot(req, res)) return;
  try {
    const booking = await createChatBooking({ ...req.body, externalRef: req.body?.external_ref });
    res.status(booking.replayed ? 200 : 201).json(booking);
  } catch (error) {
    fail(res, error);
  }
}

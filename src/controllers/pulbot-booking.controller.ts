import { Request, Response } from 'express';
import { chatGreeting } from '../services/assistant-greeting';
import { ChatBookingError, createChatBooking, listChatServices, listChatSlots } from '../services/chat-booking';
import { acceptMenu, menuReply, silence } from '../services/chat-menu';
import { authorizePulbot } from '../middleware/pulbot-inbound';

function fail(res: Response, error: unknown) {
  if (error instanceof ChatBookingError) {
    res.status(error.status).json({ message: error.message });
    return;
  }
  res.status(500).json({ message: 'No se pudo completar la reserva.' });
}

export async function profile(req: Request, res: Response) {
  if (!authorizePulbot(req, res)) return;
  try {
    res.json(await chatGreeting(String(req.query.external_ref || '')));
  } catch (error) {
    fail(res, error);
  }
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

export async function menu(req: Request, res: Response) {
  if (!authorizePulbot(req, res)) return;
  try {
    const { input, silent } = acceptMenu(req.body);
    res.json(silent ? silence : await menuReply(input));
  } catch (error) {
    if (!(error instanceof ChatBookingError)) console.error('Chat menu failed:', error);
    fail(res, error);
  }
}

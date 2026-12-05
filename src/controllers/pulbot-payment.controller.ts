import { Request, Response } from 'express';
import { authorizePulbot } from '../middleware/pulbot-inbound';
import { PaymentSettlementError, recordPayment } from '../services/payment-notice';

export async function receive(req: Request, res: Response) {
  if (!authorizePulbot(req, res)) return;
  try {
    const payment = await recordPayment(req.body ?? {});
    const status = payment.replayed ? 200 : payment.outcome === 'applied' ? 201 : 202;
    res.status(status).json({
      reference: payment.reference,
      outcome: payment.outcome,
      reason: payment.reason,
      replayed: payment.replayed,
      appointmentId: payment.appointmentId,
    });
  } catch (error) {
    if (error instanceof PaymentSettlementError) {
      res.status(error.status).json({ message: error.message });
      return;
    }
    res.status(500).json({ message: 'No se pudo registrar el cobro.' });
  }
}

import db from '../config/prisma';
import { config } from '../config/env';
import { formatDateTimeInSpanish } from '../utils/date-formatter';
import { isMailConfigured, sendMail } from './mail.service';

export type BookingEmail = {
  id: string;
  barberName: string;
  clientName: string;
  clientPhone: string | null;
  serviceName: string;
  when: string;
  total: string | null;
  discounted: boolean;
  byWhatsApp: boolean;
  reward?: string | null;
};

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => escapes[char]);

// A deposit booking may still expire, so the barber hears about it once the money arrives.
export function awaitsDeposit(row: { requiredAmount: number | null; paymentStatus: string | null }) {
  return Boolean(row.requiredAmount && row.requiredAmount > 0)
    && row.paymentStatus !== 'PARTIAL'
    && row.paymentStatus !== 'VERIFIED';
}

export function appointmentLink(appUrl: string, id: string) {
  return /^https:\/\//.test(appUrl) ? `${appUrl}/appointments/${encodeURIComponent(id)}` : null;
}

export function bookingEmail(data: BookingEmail, link: string | null) {
  const rows: [string, string][] = [
    ['Cliente', data.clientName],
    ...(data.clientPhone ? [['Teléfono', data.clientPhone] as [string, string]] : []),
    ['Servicio', data.serviceName],
    ['Cuándo', data.when],
    ...(data.total ? [[data.discounted ? 'Total con descuento' : 'Total', data.total] as [string, string]] : []),
    ...(data.reward ? [['Premio', `${data.reward} (tarjeta de cliente)`] as [string, string]] : []),
    ['Reservó por', data.byWhatsApp ? 'WhatsApp' : 'Bartop'],
  ];
  const text = [
    `Hola, ${data.barberName}. Tienes una cita nueva.`,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...(link ? ['', `Ver la cita: ${link}`] : []),
  ].join('\n');
  const html = `<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:32px 16px;background:#f4f2ec;font-family:Helvetica,Arial,sans-serif;color:#111211">
  <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden">
    <tr><td style="background:#111211;padding:22px 28px;color:#c9a961;font-size:18px;letter-spacing:4px">BARTOP</td></tr>
    <tr><td style="padding:28px">
      <h1 style="margin:0 0 6px;font-size:22px">Tienes una cita nueva</h1>
      <p style="margin:0 0 20px;font-size:15px;color:#555555">Hola, ${escape(data.barberName)}. Estos son los datos:</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px">
${rows.map(([label, value]) => `        <tr><td style="padding:10px 12px 10px 0;border-top:1px solid #e6e2d8;color:#666666">${label}</td><td style="padding:10px 0;border-top:1px solid #e6e2d8;font-weight:bold;text-align:right">${escape(value)}</td></tr>`).join('\n')}
      </table>
${link ? `      <p style="margin:24px 0 0"><a href="${escape(link)}" style="display:inline-block;background:#c9a961;color:#0f0f0f;padding:14px 22px;border-radius:8px;font-weight:bold;text-decoration:none">Ver la cita</a></p>` : ''}
    </td></tr>
  </table>
</body>
</html>`;
  return { subject: `Nueva cita: ${data.clientName}, ${data.when}`.replace(/[\r\n]+/g, ' '), text, html };
}

/** Never throws: a mail problem must not affect a booking that is already saved. */
export async function emailBarberAboutBooking(appointmentId: string, send: typeof sendMail = sendMail) {
  let claimed = false;
  try {
    if (send === sendMail && !isMailConfigured()) {
      console.warn('[booking-email] SMTP no configurado; no se avisó al barbero por correo.');
      return false;
    }
    const row = await db.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        user: { select: { name: true, phone: true } },
        service: { select: { name: true, price: true } },
        barber: { select: { name: true, email: true, priceCurrency: { select: { symbol: true } } } },
      },
    });
    if (!row || row.barberEmailSentAt || row.status === 'CANCELLED' || awaitsDeposit(row)) return false;
    const claim = await db.appointment.updateMany({
      where: { id: row.id, barberEmailSentAt: null },
      data: { barberEmailSentAt: new Date() },
    });
    if (claim.count === 0) return false;
    claimed = true;
    const total = row.totalPrice ?? row.agreedPrice ?? row.service?.price ?? null;
    const content = bookingEmail({
      id: row.id,
      barberName: row.barber.name,
      clientName: row.user?.name || row.clientName || 'Un cliente',
      clientPhone: row.clientPhone || row.user?.phone || null,
      serviceName: row.service?.name ?? 'Servicio general',
      when: formatDateTimeInSpanish(row.date, row.time),
      total: total == null ? null : `${row.barber.priceCurrency?.symbol ?? '$'}${total.toFixed(2)}`,
      discounted: Boolean(row.discountAmount),
      byWhatsApp: Boolean(row.chatRequestId),
      reward: row.rewardLabel,
    }, appointmentLink(config.publicAppUrl, row.id));
    await send({ to: row.barber.email, ...content });
    return true;
  } catch (error) {
    console.error(`[booking-email] No se pudo avisar de la cita ${appointmentId}:`, error);
    if (claimed) {
      await db.appointment.update({ where: { id: appointmentId }, data: { barberEmailSentAt: null } }).catch(() => undefined);
    }
    return false;
  }
}

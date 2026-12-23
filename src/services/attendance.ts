export type Attendance = { ok: true; repeated: boolean } | { ok: false; message: string };

/** Same-day early arrivals are fine; only a later calendar day counts as future. */
export function attendance(status: string, dateYmd: string, todayYmd: string): Attendance {
  if (status === 'COMPLETED') return { ok: true, repeated: true };
  if (status === 'CANCELLED') return { ok: false, message: 'Esta cita está cancelada y no se puede marcar como atendida.' };
  if (dateYmd > todayYmd) return { ok: false, message: 'Esta cita es de otro día. Podrás marcarla como atendida cuando llegue la fecha.' };
  return { ok: true, repeated: false };
}

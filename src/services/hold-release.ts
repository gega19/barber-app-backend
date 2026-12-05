import db from '../config/prisma';
import { holdIsDue } from './booking-terms';

export async function releaseExpiredHolds(now = new Date()) {
  const due = await db.appointment.findMany({
    where: { holdUntil: { lte: now }, status: 'PENDING', paymentStatus: 'PENDING' },
    select: { id: true, holdUntil: true, status: true, paymentStatus: true },
  });
  const ids = due.filter((row) => holdIsDue(row, now)).map((row) => row.id);
  if (ids.length === 0) return 0;
  const released = await db.appointment.updateMany({
    where: { id: { in: ids }, status: 'PENDING', paymentStatus: 'PENDING' },
    data: { status: 'CANCELLED' },
  });
  return released.count;
}

function watchHolds() {
  releaseExpiredHolds().catch((error) => console.error('Error releasing expired holds:', error));
}

export function startHoldRelease() {
  watchHolds();
  const timer = setInterval(watchHolds, 60_000);
  timer.unref();
}

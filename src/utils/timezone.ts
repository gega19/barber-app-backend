import { toZonedTime, fromZonedTime, formatInTimeZone } from 'date-fns-tz';

export const DEFAULT_TZ = process.env.APP_TIMEZONE || 'America/Caracas';

export function parseYmdAsUtcDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0));
}

export function endOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999));
}

export function getUtcDayOfWeek(date: Date): number {
  return startOfUtcDay(date).getUTCDay();
}

/**
 * Devuelve la fecha/hora actual ("ahora") en la timezone especificada.
 * Si no se especifica timezone, usa la de Venezuela (default histórico).
 */
export function getNowInTimezone(timezone: string = DEFAULT_TZ): Date {
  return toZonedTime(new Date(), timezone);
}

/** Compatibilidad hacia atrás — usa Venezuela como timezone */
export function getNowInAppTimezone(): Date {
  return getNowInTimezone(DEFAULT_TZ);
}

/**
 * Construye el DateTime absoluto (UTC) de una cita,
 * interpretando `date` + `time` en la timezone del barbero.
 *
 * Ejemplo:
 *   date = 2026-05-01 (UTC midnight), time = "10:00", timezone = "America/Bogota"
 *   → Devuelve 2026-05-01T15:00:00Z  (10am Bogotá = 3pm UTC)
 */
export function getAppointmentDateTimeInTz(
  date: Date,
  time: string,
  timezone: string = DEFAULT_TZ,
): Date {
  const [hours, minutes] = time.split(':').map(Number);
  const year  = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day   = String(date.getUTCDate()).padStart(2, '0');
  const hh    = String(hours).padStart(2, '0');
  const mm    = String(minutes).padStart(2, '0');

  // ISO-8601 local (sin offset) en la timezone del barbero
  const localDateTimeStr = `${year}-${month}-${day}T${hh}:${mm}:00`;

  // fromZonedTime convierte "hora local en esa TZ" a UTC absoluto
  return fromZonedTime(localDateTimeStr, timezone);
}

/**
 * Compatibilidad hacia atrás — usa Venezuela como timezone.
 * Mantener para no romper código existente.
 */
export function getAppointmentDateTime(date: Date, time: string): Date {
  return getAppointmentDateTimeInTz(date, time, DEFAULT_TZ);
}

/** yyyy-MM-DD del día de calendario almacenado en la fecha de cita (usa componentes UTC, alineado con getAppointmentDateTimeInTz). */
export function appointmentStorageYmd(date: Date): string {
  const normalized = startOfUtcDay(date);
  const year = normalized.getUTCFullYear();
  const month = String(normalized.getUTCMonth() + 1).padStart(2, '0');
  const day = String(normalized.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayYmdInTimezone(timezone: string): string {
  return formatInTimeZone(new Date(), timezone, 'yyyy-MM-dd');
}

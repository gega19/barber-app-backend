import { appointmentStorageYmd } from './timezone';

const MONTHS_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/**
 * Formatea una fecha civil en español usando componentes UTC (día neutro servidor).
 */
export function formatDateInSpanishUtcCalendar(date: Date): string {
  const day = date.getUTCDate();
  const month = MONTHS_ES[date.getUTCMonth()];
  const year = date.getUTCFullYear();

  return `${day} de ${month} de ${year}`;
}

/**
 * Formatea una fecha en español
 * @param date - Fecha a formatear
 * @returns Fecha formateada en español (ej: "20 de noviembre de 2024")
 */
export function formatDateInSpanish(date: Date): string {
  const day = date.getUTCDate();
  const month = MONTHS_ES[date.getUTCMonth()];
  const year = date.getUTCFullYear();

  return `${day} de ${month} de ${year}`;
}

/**
 * Formatea día civil + hora (barbería) sin depender de la TZ local del proceso Node.
 */
export function formatDateTimeInSpanishFromYmd(dateYmd: string, time: string): string {
  const [yStr, mStr, dStr] = dateYmd.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const d = parseInt(dStr, 10);
  const cal = new Date(Date.UTC(y, m - 1, d));
  const dateStr = formatDateInSpanishUtcCalendar(cal);
  return `${dateStr} a las ${time}`;
}

/**
 * Formatea una fecha y hora en español
 * @param date - Fecha a formatear
 * @param time - Hora en formato "HH:MM"
 * @returns Fecha y hora formateada (ej: "20 de noviembre de 2024 a las 14:00")
 */
export function formatDateTimeInSpanish(date: Date, time: string): string {
  return formatDateTimeInSpanishFromYmd(appointmentStorageYmd(date), time);
}


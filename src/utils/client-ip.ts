import { Request } from 'express';

function normalizeIp(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let ip = raw.trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  return ip || undefined;
}

function isPrivateOrLoopback(ip: string): boolean {
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  if (ip.startsWith('172.')) {
    const second = Number.parseInt(ip.split('.')[1] ?? '', 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

/** Client IP for geo lookup — prefers public IP from proxy headers. */
export function resolveClientIp(req: Request): string | undefined {
  const forwardedFor = req.headers['x-forwarded-for'];
  const candidates: Array<string | undefined> = [
    typeof forwardedFor === 'string' ? forwardedFor.split(',')[0] : undefined,
    typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'] : undefined,
    typeof req.headers['x-client-ip'] === 'string' ? req.headers['x-client-ip'] : undefined,
    req.ip,
    req.socket.remoteAddress,
  ];

  for (const candidate of candidates) {
    const ip = normalizeIp(candidate);
    if (ip && !isPrivateOrLoopback(ip)) {
      return ip;
    }
  }

  return normalizeIp(candidates.find(Boolean));
}

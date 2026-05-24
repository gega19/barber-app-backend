import { Request, Response, NextFunction } from 'express';
import geoip from 'geoip-lite';

// Extendemos Request de Express para inyectar suggestedCountry
declare global {
  namespace Express {
    interface Request {
      suggestedCountry?: string;
    }
  }
}

export const detectCountryMiddleware = (req: Request, res: Response, next: NextFunction) => {
  try {
    // Obtener la IP real, incluso si estamos detrás de un proxy (ej. Railway/Nginx)
    const forwardedFor = req.headers['x-forwarded-for'];
    const realIp = req.headers['x-real-ip'];
    const clientIp = req.headers['x-client-ip'];
    const remoteAddress = req.socket.remoteAddress;
    const ip =
      (typeof forwardedFor === 'string' && forwardedFor.split(',')[0]?.trim()) ||
      (typeof realIp === 'string' && realIp.trim()) ||
      (typeof clientIp === 'string' && clientIp.trim()) ||
      remoteAddress;

    console.log(
      '[detect-country] request ip context',
      JSON.stringify({
        forwardedFor: typeof forwardedFor === 'string' ? forwardedFor : null,
        realIp: typeof realIp === 'string' ? realIp : null,
        clientIp: typeof clientIp === 'string' ? clientIp : null,
        remoteAddress,
        chosenIp: ip,
      }),
    );

    if (ip && ip !== '127.0.0.1' && ip !== '::1') {
      const geo = geoip.lookup(ip);
      if (geo && geo.country) {
        req.suggestedCountry = geo.country; // ISO 3166-1 alpha-2 (ej. "VE", "CO", "MX")
        console.log(
          '[detect-country] geo match',
          JSON.stringify({ ip, country: geo.country, range: geo.range }),
        );
      } else {
        console.log('[detect-country] geo lookup without country', JSON.stringify({ ip }));
      }
    } else {
      console.log('[detect-country] skipped localhost/private ip', JSON.stringify({ ip }));
    }
  } catch (error) {
    console.warn('[detect-country] Error detectando país por IP:', error);
  }

  next();
};

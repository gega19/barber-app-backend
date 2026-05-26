import { Request, Response, NextFunction } from 'express';
import geoip from 'geoip-lite';
import { resolveClientIp } from '../utils/client-ip';

declare global {
  namespace Express {
    interface Request {
      suggestedCountry?: string;
    }
  }
}

export const detectCountryMiddleware = (req: Request, res: Response, next: NextFunction) => {
  try {
    const ip = resolveClientIp(req);

    console.log(
      '[detect-country] request ip context',
      JSON.stringify({
        forwardedFor: req.headers['x-forwarded-for'] ?? null,
        realIp: req.headers['x-real-ip'] ?? null,
        clientIp: req.headers['x-client-ip'] ?? null,
        remoteAddress: req.socket.remoteAddress,
        reqIp: req.ip,
        chosenIp: ip ?? null,
      }),
    );

    if (ip) {
      const geo = geoip.lookup(ip);
      if (geo?.country) {
        req.suggestedCountry = geo.country;
        console.log(
          '[detect-country] geo match',
          JSON.stringify({ ip, country: geo.country }),
        );
      } else {
        console.log('[detect-country] geo lookup without country', JSON.stringify({ ip }));
      }
    } else {
      console.log('[detect-country] no public client ip available');
    }
  } catch (error) {
    console.warn('[detect-country] Error detectando país por IP:', error);
  }

  next();
};

import { Router, Request, Response } from 'express';
import { detectCountryMiddleware } from '../middleware/detect-country.middleware';
import countryConfigService from '../services/country-config.service';

const router = Router();

/**
 * GET /api/countries
 * Lista de países activos con su timezone, prefijo y moneda.
 * No requiere autenticación — se usa para poblar selectores en el frontend.
 */
router.get('/detect', detectCountryMiddleware, async (req: Request, res: Response) => {
  try {
    const suggested = req.suggestedCountry?.toUpperCase();
    const activeCountries = await countryConfigService.getActiveCountries();
    const supportedCodes = new Set(activeCountries.map((country) => country.code.toUpperCase()));
    const country = suggested && supportedCodes.has(suggested) ? suggested : 'VE';

    res.json({
      country,
      detectedCountry: suggested ?? null,
      supported: supportedCodes.has(country),
    });
  } catch (error) {
    console.error('[countries] Error detecting country:', error);
    res.status(500).json({ error: 'Error al detectar el país' });
  }
});

router.get('/', async (_req: Request, res: Response) => {
  try {
    const countries = await countryConfigService.getActiveCountries();
    res.json(countries);
  } catch (error) {
    console.error('[countries] Error fetching countries:', error);
    res.status(500).json({ error: 'Error al obtener los países' });
  }
});

export default router;

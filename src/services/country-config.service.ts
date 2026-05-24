import prisma from '../config/prisma';

export class CountryConfigService {
  /** Devuelve todos los países activos, ordenados por nombre */
  async getActiveCountries() {
    return prisma.countryConfig.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        code: true,
        name: true,
        timezone: true,
        phonePrefix: true,
        currency: true,
        currencySymbol: true,
      },
    });
  }

  /** Devuelve la config completa de un país por código ISO */
  async getByCode(code: string) {
    return prisma.countryConfig.findUnique({
      where: { code: code.toUpperCase() },
    });
  }

  /**
   * Devuelve la timezone de un país dado su código ISO.
   * Fallback: America/Caracas (Venezuela) si no se encuentra.
   */
  async getTimezone(code: string | null | undefined): Promise<string> {
    if (!code) return 'America/Caracas';
    const config = await this.getByCode(code);
    return config?.timezone ?? 'America/Caracas';
  }

  /** Crea o actualiza la configuración de un país (para admin) */
  async upsertCountry(data: {
    code: string;
    name: string;
    timezone: string;
    phonePrefix: string;
    currency: string;
    currencySymbol: string;
    isActive?: boolean;
  }) {
    return prisma.countryConfig.upsert({
      where: { code: data.code.toUpperCase() },
      update: {
        name: data.name,
        timezone: data.timezone,
        phonePrefix: data.phonePrefix,
        currency: data.currency,
        currencySymbol: data.currencySymbol,
        isActive: data.isActive ?? true,
      },
      create: {
        code: data.code.toUpperCase(),
        name: data.name,
        timezone: data.timezone,
        phonePrefix: data.phonePrefix,
        currency: data.currency,
        currencySymbol: data.currencySymbol,
        isActive: data.isActive ?? true,
      },
    });
  }
}

export default new CountryConfigService();

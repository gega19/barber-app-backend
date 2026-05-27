import { BarberPaymentOptionKind, Prisma } from '@prisma/client';
import prisma from '../config/prisma';

type PaymentMethodDto = {
  id: string;
  name: string;
  icon: string | null;
  isActive: boolean;
  type: string | null;
  config: Record<string, unknown>;
};

type SaveBarberPaymentOptionInput = {
  barberId: string;
  templateId?: string | null;
  name?: string;
  icon?: string | null;
  isActive?: boolean;
  sortOrder?: number;
  config?: Record<string, unknown> | null;
};

export class BarberPaymentOptionService {
  private toDto(option: {
    id: string;
    label: string;
    icon: string | null;
    isEnabled: boolean;
    kind: BarberPaymentOptionKind;
    templateId: string | null;
    sortOrder: number;
    instructions: unknown;
  }): PaymentMethodDto {
    return {
      id: option.id,
      name: option.label,
      icon: option.icon,
      isActive: option.isEnabled,
      type: option.kind,
      config: {
        ...(option.instructions && typeof option.instructions === 'object'
          ? (option.instructions as Record<string, unknown>)
          : {}),
        templateId: option.templateId,
        sortOrder: option.sortOrder,
      },
    };
  }

  private async getBarberCountry(barberId: string): Promise<string> {
    const barber = await prisma.barber.findUnique({
      where: { id: barberId },
      select: { country: true },
    });

    return (barber?.country ?? 'VE').toUpperCase();
  }

  async getBarberPaymentOptions(barberId: string): Promise<PaymentMethodDto[]> {
    const options = await prisma.barberPaymentOption.findMany({
      where: { barberId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });

    return options.map((option) => this.toDto(option));
  }

  async getTemplatesForBarber(barberId: string): Promise<PaymentMethodDto[]> {
    const country = await this.getBarberCountry(barberId);
    const links = await prisma.paymentMethodTemplateCountry.findMany({
      where: { countryCode: country },
      include: { template: true },
      orderBy: { template: { sortOrder: 'asc' } },
    });

    return links.map(({ template }) => ({
      id: template.id,
      name: template.defaultLabel,
      icon: template.defaultIcon,
      isActive: true,
      type: 'TEMPLATE',
      config: {
        templateId: template.id,
        category: template.category,
        sortOrder: template.sortOrder,
        country,
      },
    }));
  }

  async createBarberPaymentOption(input: SaveBarberPaymentOptionInput): Promise<PaymentMethodDto> {
    let name = (input.name ?? '').trim();
    let icon = input.icon ?? null;
    let kind: BarberPaymentOptionKind = input.templateId ? BarberPaymentOptionKind.TEMPLATE : BarberPaymentOptionKind.CUSTOM;
    let templateId: string | null = input.templateId ?? null;
    let config = input.config ?? null;

    if (input.templateId) {
      const template = await prisma.paymentMethodTemplate.findUnique({
        where: { id: input.templateId },
      });

      if (!template) {
        throw new Error('Plantilla de método de pago no encontrada');
      }

      name = name || template.defaultLabel;
      icon = icon ?? template.defaultIcon;
      config = {
        ...(config ?? {}),
        category: template.category,
        templateKey: template.key,
      };
      kind = BarberPaymentOptionKind.TEMPLATE;
    }

    if (!name) {
      throw new Error('El nombre del método de pago es requerido');
    }

    const created = await prisma.barberPaymentOption.create({
      data: {
        barberId: input.barberId,
        kind,
        templateId,
        label: name,
        icon,
        instructions: config ? (config as Prisma.InputJsonValue) : undefined,
        sortOrder: input.sortOrder ?? 0,
        isEnabled: input.isActive ?? true,
      },
    });

    return this.toDto(created);
  }

  async updateBarberPaymentOption(
    id: string,
    input: Omit<SaveBarberPaymentOptionInput, 'barberId'>,
  ): Promise<PaymentMethodDto> {
    const current = await prisma.barberPaymentOption.findUnique({ where: { id } });

    if (!current) {
      throw new Error('Método de pago no encontrado');
    }

    const nextLabel = (input.name ?? current.label).trim();
    const nextIcon = input.icon !== undefined ? input.icon : current.icon;
    const nextTemplateId = input.templateId !== undefined ? input.templateId : current.templateId;
    const nextConfig =
      input.config !== undefined
        ? input.config
        : (current.instructions as Record<string, unknown> | null);
    const nextKind = nextTemplateId ? BarberPaymentOptionKind.TEMPLATE : current.kind;

    const updated = await prisma.barberPaymentOption.update({
      where: { id },
      data: {
        kind: nextKind,
        templateId: nextTemplateId,
        label: nextLabel,
        icon: nextIcon,
        instructions: nextConfig ? (nextConfig as Prisma.InputJsonValue) : undefined,
        sortOrder: input.sortOrder ?? current.sortOrder,
        isEnabled: input.isActive ?? current.isEnabled,
      },
    });

    return this.toDto(updated);
  }

  /** Desactivar o reactivar sin borrar el registro (aparece en lista de desactivados). */
  async setBarberPaymentOptionEnabled(id: string, isEnabled: boolean): Promise<PaymentMethodDto> {
    const current = await prisma.barberPaymentOption.findUnique({ where: { id } });

    if (!current) {
      throw new Error('Método de pago no encontrado');
    }

    const updated = await prisma.barberPaymentOption.update({
      where: { id },
      data: { isEnabled },
    });

    return this.toDto(updated);
  }

  /** Elimina el método de forma permanente (no aparece en desactivados). */
  async deleteBarberPaymentOption(id: string): Promise<void> {
    const current = await prisma.barberPaymentOption.findUnique({ where: { id } });

    if (!current) {
      throw new Error('Método de pago no encontrado');
    }

    await prisma.barberPaymentOption.delete({ where: { id } });
  }
}

export default new BarberPaymentOptionService();
import prisma from '../config/prisma';
import { BarberPaymentOptionKind } from '@prisma/client';

export class PaymentMethodService {
  /**
   * Lista métodos para reservar. Con barberId: opciones del barbero (plantilla/custom);
   * si el barbero no tiene ninguna, mismo comportamiento que sin barbero (catálogo global).
   */
  async getActivePaymentMethods(barberId?: string) {
    if (barberId) {
      const custom = await prisma.barberPaymentOption.findMany({
        where: { barberId, isEnabled: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });
      if (custom.length > 0) {
        return custom.map((o) => ({
          id: o.id,
          name: o.label,
          icon: o.icon,
          isActive: true,
          type: o.kind === BarberPaymentOptionKind.TEMPLATE ? 'BARBER_TEMPLATE' : 'CUSTOM',
          config: (o.instructions as Record<string, unknown> | null) ?? {},
        }));
      }
    }

    const paymentMethods = await prisma.paymentMethod.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });

    return paymentMethods;
  }

  async getAllPaymentMethods() {
    const paymentMethods = await prisma.paymentMethod.findMany({
      orderBy: { name: 'asc' },
    });

    return paymentMethods;
  }

  async getPaymentMethodById(id: string) {
    const paymentMethod = await prisma.paymentMethod.findUnique({
      where: { id },
    });

    return paymentMethod;
  }

  async createPaymentMethod(data: {
    name: string;
    icon?: string;
    type?: string;
    config?: any;
    isActive?: boolean;
  }) {
    const paymentMethod = await prisma.paymentMethod.create({
      data: {
        name: data.name,
        icon: data.icon,
        type: data.type || null,
        config: data.config || null,
        isActive: data.isActive ?? true,
      },
    });

    return paymentMethod;
  }

  async updatePaymentMethod(id: string, data: {
    name?: string;
    icon?: string;
    type?: string;
    config?: any;
    isActive?: boolean;
  }) {
    const paymentMethod = await prisma.paymentMethod.update({
      where: { id },
      data: {
        ...(data.name && { name: data.name }),
        ...(data.icon !== undefined && { icon: data.icon }),
        ...(data.type !== undefined && { type: data.type || null }),
        ...(data.config !== undefined && { config: data.config || null }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
      },
    });

    return paymentMethod;
  }

  async deletePaymentMethod(id: string) {
    await prisma.paymentMethod.delete({
      where: { id },
    });
  }
}

export default new PaymentMethodService();


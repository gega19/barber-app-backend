import { Request, Response } from 'express';
import prisma from '../config/prisma';
import barberPaymentOptionService from '../services/barber-payment-option.service';

async function assertCanManageBarber(req: Request, barberId: string): Promise<boolean> {
  if (req.user?.role === 'ADMIN') {
    return true;
  }

  const email = req.user?.email;
  if (!email) {
    return false;
  }

  const barber = await prisma.barber.findUnique({
    where: { id: barberId },
    select: { email: true },
  });

  return barber?.email?.toLowerCase() === email.toLowerCase();
}

class BarberPaymentOptionController {
  async getByBarber(req: Request, res: Response): Promise<void> {
    try {
      const { barberId } = req.params;
      const allowed = await assertCanManageBarber(req, barberId);
      if (!allowed) {
        res.status(403).json({ success: false, message: 'No tienes permisos para ver estos métodos de pago' });
        return;
      }

      const data = await barberPaymentOptionService.getBarberPaymentOptions(barberId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to get barber payment options';
      res.status(500).json({ success: false, message });
    }
  }

  async getTemplates(req: Request, res: Response): Promise<void> {
    try {
      const { barberId } = req.params;
      const allowed = await assertCanManageBarber(req, barberId);
      if (!allowed) {
        res.status(403).json({ success: false, message: 'No tienes permisos para ver estas plantillas' });
        return;
      }

      const data = await barberPaymentOptionService.getTemplatesForBarber(barberId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to get payment templates';
      res.status(500).json({ success: false, message });
    }
  }

  async create(req: Request, res: Response): Promise<void> {
    try {
      const { barberId, name, icon, templateId, sortOrder, config, isActive } = req.body;

      if (!barberId || typeof barberId !== 'string') {
        res.status(400).json({ success: false, message: 'barberId es requerido' });
        return;
      }

      const allowed = await assertCanManageBarber(req, barberId);
      if (!allowed) {
        res.status(403).json({ success: false, message: 'No tienes permisos para crear métodos de pago' });
        return;
      }

      const data = await barberPaymentOptionService.createBarberPaymentOption({
        barberId,
        name,
        icon,
        templateId,
        sortOrder: typeof sortOrder === 'number' ? sortOrder : undefined,
        config: config && typeof config === 'object' ? config : undefined,
        isActive: typeof isActive === 'boolean' ? isActive : undefined,
      });

      res.status(201).json({ success: true, data });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create payment option';
      res.status(500).json({ success: false, message });
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { name, icon, templateId, sortOrder, config, isActive } = req.body;

      const current = await prisma.barberPaymentOption.findUnique({
        where: { id },
        select: { barberId: true },
      });

      if (!current) {
        res.status(404).json({ success: false, message: 'Método de pago no encontrado' });
        return;
      }

      const allowed = await assertCanManageBarber(req, current.barberId);
      if (!allowed) {
        res.status(403).json({ success: false, message: 'No tienes permisos para editar este método de pago' });
        return;
      }

      const data = await barberPaymentOptionService.updateBarberPaymentOption(id, {
        name,
        icon,
        templateId,
        sortOrder: typeof sortOrder === 'number' ? sortOrder : undefined,
        config: config && typeof config === 'object' ? config : undefined,
        isActive: typeof isActive === 'boolean' ? isActive : undefined,
      });

      res.status(200).json({ success: true, data });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update payment option';
      res.status(500).json({ success: false, message });
    }
  }

  async setEnabled(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { isActive } = req.body;

      if (typeof isActive !== 'boolean') {
        res.status(400).json({ success: false, message: 'isActive (boolean) es requerido' });
        return;
      }

      const current = await prisma.barberPaymentOption.findUnique({
        where: { id },
        select: { barberId: true },
      });

      if (!current) {
        res.status(404).json({ success: false, message: 'Método de pago no encontrado' });
        return;
      }

      const allowed = await assertCanManageBarber(req, current.barberId);
      if (!allowed) {
        res.status(403).json({ success: false, message: 'No tienes permisos para modificar este método de pago' });
        return;
      }

      const data = await barberPaymentOptionService.setBarberPaymentOptionEnabled(id, isActive);
      res.status(200).json({
        success: true,
        data,
        message: isActive ? 'Método activado' : 'Método desactivado',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update payment option status';
      res.status(500).json({ success: false, message });
    }
  }

  async delete(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;

      const current = await prisma.barberPaymentOption.findUnique({
        where: { id },
        select: { barberId: true },
      });

      if (!current) {
        res.status(404).json({ success: false, message: 'Método de pago no encontrado' });
        return;
      }

      const allowed = await assertCanManageBarber(req, current.barberId);
      if (!allowed) {
        res.status(403).json({ success: false, message: 'No tienes permisos para eliminar este método de pago' });
        return;
      }

      await barberPaymentOptionService.deleteBarberPaymentOption(id);
      res.status(200).json({ success: true, message: 'Método de pago eliminado' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete payment option';
      res.status(500).json({ success: false, message });
    }
  }
}

export default new BarberPaymentOptionController();
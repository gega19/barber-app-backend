import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma';

export type UserRole = 'ADMIN' | 'CLIENT' | 'USER' | 'BARBERSHOP' | 'BARBER';

/**
 * Middleware para verificar que el usuario tenga uno de los roles permitidos.
 * Si el rol del token no está permitido, se consulta el rol actual en BD:
 * un token emitido antes de un cambio de rol (p. ej. become-barber) sigue
 * llevando el rol viejo hasta que se refresca.
 */
export const requireRole = (...allowedRoles: UserRole[]) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: 'Unauthorized: No user found',
      });
      return;
    }

    if (allowedRoles.includes(req.user.role as UserRole)) {
      next();
      return;
    }

    try {
      const dbUser = await prisma.user.findUnique({
        where: { id: req.user.userId },
        select: { role: true },
      });
      const dbRole = dbUser?.role?.toString() as UserRole | undefined;
      if (dbRole && allowedRoles.includes(dbRole)) {
        req.user.role = dbRole;
        next();
        return;
      }
    } catch (error) {
      console.error('requireRole: failed to load role from DB', error);
    }

    res.status(403).json({
      success: false,
      message: `Forbidden: Access denied. Required roles: ${allowedRoles.join(', ')}`,
    });
  };
};

/**
 * Middleware específico para verificar acceso al backoffice
 * Solo ADMIN y CLIENT pueden acceder
 */
export const requireBackofficeAccess = requireRole('ADMIN', 'CLIENT');

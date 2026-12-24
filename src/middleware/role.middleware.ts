import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma';

export type UserRole = 'ADMIN' | 'CLIENT' | 'USER' | 'BARBERSHOP' | 'BARBER';

/**
 * Allows the request when the user holds one of the given roles.
 * A token issued before a role change (e.g. become-barber) keeps the old role
 * until it is refreshed, so the stored role is checked before refusing.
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

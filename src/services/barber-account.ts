import db from '../config/prisma';

export function barberForUser(userId: string) {
  return db.user
    .findUnique({ where: { id: userId }, select: { email: true } })
    .then((user) =>
      user
        ? db.barber.findUnique({
            where: { email: user.email },
            select: { id: true },
          })
        : null,
    );
}

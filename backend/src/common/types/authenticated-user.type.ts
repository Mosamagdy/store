import type { Role } from '@prisma/client';

/** Shape attached to `req.user` by JwtStrategy. */
export interface AuthenticatedUser {
  id: string;
  email: string;
  role: Role;
  isGuest: boolean;
}

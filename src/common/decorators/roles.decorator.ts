import { SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

export const ROLES_KEY = 'roles';
/** Explicit role requirement; enforced by RolesGuard. Admin routes must set this. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

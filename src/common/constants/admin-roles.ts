import { Role } from '@prisma/client';

/** Roles allowed into the admin panel. */
export const ADMIN_PANEL_ROLES = [Role.ADMIN, Role.STAFF] as const;

/** Destructive or financial actions — STAFF is excluded. */
export const ADMIN_ONLY_ROLES = [Role.ADMIN] as const;
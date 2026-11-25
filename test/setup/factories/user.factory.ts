import { argon2id, hash } from 'argon2';
import { PrismaClient, Role, UserStatus, type Prisma, type User } from '@prisma/client';

/** Same argon2 parameters the app and the admin seed use, so hashes verify. */
const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** Password every factory account is created with, unless a test says otherwise. */
export const TEST_PASSWORD = 'Test-Password-123!';

let sequence = 0;

/** Collision-free within a run; `.test` TLD so these addresses are never real. */
export function uniqueEmail(kind = 'user'): string {
  sequence += 1;
  return `${kind}.${process.pid}.${sequence}@example.test`;
}

export interface CreatedAccount {
  user: User;
  /** The plaintext behind `user.passwordHash`, for logging in over HTTP. */
  password: string;
}

export async function createUser(
  client: PrismaClient,
  overrides: Partial<Prisma.UserUncheckedCreateInput> & { password?: string } = {},
): Promise<CreatedAccount> {
  const { password = TEST_PASSWORD, ...rest } = overrides;
  const user = await client.user.create({
    data: {
      email: uniqueEmail('customer'),
      name: 'Test Customer',
      passwordHash: await hash(password, ARGON2_OPTIONS),
      role: Role.CUSTOMER,
      status: UserStatus.ACTIVE,
      isGuest: false,
      ...rest,
    },
  });
  return { user, password };
}

export async function createAdmin(
  client: PrismaClient,
  overrides: Partial<Prisma.UserUncheckedCreateInput> & { password?: string } = {},
): Promise<CreatedAccount> {
  return createUser(client, { email: uniqueEmail('admin'), name: 'Test Admin', role: Role.ADMIN, ...overrides });
}

/**
 * Guest accounts have no usable password: the app refuses to log them in (they
 * only exist behind orders), so the hash is random.
 */
export async function createGuest(client: PrismaClient): Promise<User> {
  return client.user.create({
    data: {
      email: uniqueEmail('guest'),
      passwordHash: await hash(crypto.randomUUID(), ARGON2_OPTIONS),
      role: Role.CUSTOMER,
      status: UserStatus.ACTIVE,
      isGuest: true,
    },
  });
}

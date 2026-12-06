import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { envSchema, type EnvVars } from './env.validation.js';
import { configurations } from './configuration.js';

/**
 * Fail-fast env validation. Error messages list variable names only — never
 * values. Note what this does NOT do: `process.env` stays string-valued, so
 * `load` factories must coerce types themselves (see configuration.ts). The
 * validated object is kept for ConfigService's root-level lookups only.
 */
function validateEnv(raw: Record<string, unknown>): EnvVars {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration -> ${issues}`);
  }
  return parsed.data;
}

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      expandVariables: true,
      load: configurations,
      validate: validateEnv,
    }),
  ],
})
export class AppConfigModule {}

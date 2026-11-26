import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('ThrottlingModule wiring (R3-0002)', () => {
  it('AppModule imports ThrottlingModule into ThrottlerModule.forRootAsync', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/app.module.ts'), 'utf8');
    expect(app).toMatch(/ThrottlingModule/);
    expect(app).toMatch(/ThrottlerModule\.forRootAsync\(\{[\s\S]*imports:\s*\[ThrottlingModule\]/);
    expect(app).not.toMatch(/providers:\s*\[[\s\S]*RedisThrottlerStorage/);
  });

  it('ThrottlingModule exports RedisThrottlerStorage', () => {
    const mod = readFileSync(
      resolve(process.cwd(), 'src/common/throttling/throttling.module.ts'),
      'utf8',
    );
    expect(mod).toMatch(/exports:\s*\[RedisThrottlerStorage\]/);
  });
});

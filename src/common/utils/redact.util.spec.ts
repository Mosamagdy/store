import { redactSensitive } from './redact.util.js';

describe('redactSensitive', () => {
  it('redacts sensitive keys recursively', () => {
    expect(
      redactSensitive({
        email: 'a@b.com',
        passwordHash: 'secret',
        nested: { refreshToken: 'x', ok: 1 },
      }),
    ).toEqual({
      email: 'a@b.com',
      passwordHash: '[REDACTED]',
      nested: { refreshToken: '[REDACTED]', ok: 1 },
    });
  });
});
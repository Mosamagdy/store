import { adminSseCaps, catalogSseCaps } from './sse-caps.js';

describe('sse-caps (FIN-0006A)', () => {
  it('defaults catalogue to 40/IP and 2000 global', () => {
    expect(catalogSseCaps({})).toEqual({ maxPerIp: 40, maxGlobal: 2000 });
  });

  it('reads SSE_MAX_PER_IP and SSE_MAX_GLOBAL', () => {
    expect(
      catalogSseCaps({
        SSE_MAX_PER_IP: '40',
        SSE_MAX_GLOBAL: '2000',
      }),
    ).toEqual({ maxPerIp: 40, maxGlobal: 2000 });
    expect(
      catalogSseCaps({
        SSE_MAX_PER_IP: '12',
        SSE_MAX_GLOBAL: '900',
      }),
    ).toEqual({ maxPerIp: 12, maxGlobal: 900 });
  });

  it('rejects non-positive env with fallback', () => {
    expect(catalogSseCaps({ SSE_MAX_PER_IP: '0', SSE_MAX_GLOBAL: '-1' })).toEqual({
      maxPerIp: 40,
      maxGlobal: 2000,
    });
  });

  it('admin caps default tighter per-IP', () => {
    expect(adminSseCaps({}).maxPerIp).toBe(20);
  });
});

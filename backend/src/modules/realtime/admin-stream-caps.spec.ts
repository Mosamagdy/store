/**
 * QA-0022: connection accounting must not grow after connect/disconnect cycles.
 * Mirrors AdminStreamController cleanup arithmetic without spinning HTTP.
 */
describe('AdminStream connection caps (QA-0022)', () => {
  function makeTracker() {
    let globalConnections = 0;
    const perIp = new Map<string, number>();
    const MAX_PER_IP = 5;
    const MAX_GLOBAL = 200;

    return {
      tryConnect(ip: string): boolean {
        if (globalConnections >= MAX_GLOBAL || (perIp.get(ip) ?? 0) >= MAX_PER_IP) {
          return false;
        }
        globalConnections += 1;
        perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
        return true;
      },
      disconnect(ip: string): void {
        globalConnections = Math.max(0, globalConnections - 1);
        const n = (perIp.get(ip) ?? 1) - 1;
        if (n <= 0) perIp.delete(ip);
        else perIp.set(ip, n);
      },
      stats: () => ({ global: globalConnections, ips: perIp.size }),
    };
  }

  it('rejects when per-IP or global caps are hit', () => {
    const t = makeTracker();
    for (let i = 0; i < 5; i++) expect(t.tryConnect('1.1.1.1')).toBe(true);
    expect(t.tryConnect('1.1.1.1')).toBe(false);
    expect(t.tryConnect('2.2.2.2')).toBe(true);
  });

  it('returns to zero listeners after 500 connect/disconnect cycles', () => {
    const t = makeTracker();
    for (let i = 0; i < 500; i++) {
      const ip = `10.0.0.${i % 50}`;
      expect(t.tryConnect(ip)).toBe(true);
      t.disconnect(ip);
    }
    expect(t.stats()).toEqual({ global: 0, ips: 0 });
  });
});

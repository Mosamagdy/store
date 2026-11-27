import { Injectable } from '@nestjs/common';

export type SseStreamKind = 'catalog' | 'admin';

export interface SseConnectionSnapshot {
  global: number;
  ips: number;
}

interface StreamSlot {
  global: number;
  readonly perIp: Map<string, number>;
}

/**
 * Central connection caps + accounting for catalog/admin SSE (FIN-0004).
 * Ensures per-IP map entries are removed when counts hit zero.
 */
@Injectable()
export class SseConnectionRegistryService {
  private readonly slots: Record<SseStreamKind, StreamSlot> = {
    catalog: { global: 0, perIp: new Map() },
    admin: { global: 0, perIp: new Map() },
  };

  /** Peek without acquiring — used by capacity probes so clients can fall back to polling. */
  wouldAllow(
    kind: SseStreamKind,
    ip: string,
    maxGlobal: number,
    maxPerIp: number,
  ): boolean {
    const slot = this.slots[kind];
    return slot.global < maxGlobal && (slot.perIp.get(ip) ?? 0) < maxPerIp;
  }

  tryAcquire(
    kind: SseStreamKind,
    ip: string,
    maxGlobal: number,
    maxPerIp: number,
  ): boolean {
    if (!this.wouldAllow(kind, ip, maxGlobal, maxPerIp)) {
      return false;
    }
    const slot = this.slots[kind];
    slot.global += 1;
    slot.perIp.set(ip, (slot.perIp.get(ip) ?? 0) + 1);
    return true;
  }

  release(kind: SseStreamKind, ip: string): void {
    const slot = this.slots[kind];
    slot.global = Math.max(0, slot.global - 1);
    const n = (slot.perIp.get(ip) ?? 1) - 1;
    if (n <= 0) slot.perIp.delete(ip);
    else slot.perIp.set(ip, n);
  }

  snapshot(kind: SseStreamKind): SseConnectionSnapshot {
    const slot = this.slots[kind];
    return { global: slot.global, ips: slot.perIp.size };
  }

  snapshotAll(): Record<SseStreamKind, SseConnectionSnapshot> {
    return {
      catalog: this.snapshot('catalog'),
      admin: this.snapshot('admin'),
    };
  }
}
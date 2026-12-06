import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Debounced, non-blocking storefront on-demand revalidation.
 * Failures never propagate to the caller (admin mutations stay fast).
 */
@Injectable()
export class StorefrontRevalidateClient {
  private readonly logger = new Logger(StorefrontRevalidateClient.name);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingTags = new Set<string>();
  private pendingPaths = new Set<string>();

  constructor(private readonly config: ConfigService) {}

  enqueue(input: { tags?: string[]; paths?: string[] }): void {
    for (const t of input.tags ?? []) this.pendingTags.add(t);
    for (const p of input.paths ?? []) this.pendingPaths.add(p);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      const tags = [...this.pendingTags];
      const paths = [...this.pendingPaths];
      this.pendingTags.clear();
      this.pendingPaths.clear();
      void this.flush(tags, paths);
    }, 400);
  }

  private async flush(tags: string[], paths: string[]): Promise<void> {
    const base = this.config.get<string>('app.storefrontUrl')?.replace(/\/+$/, '') ?? '';
    const secret = this.config.get<string>('app.revalidationSecret')?.trim() ?? '';
    if (!base || !secret) {
      this.logger.debug('Skipping revalidate (STOREFRONT_URL or REVALIDATION_SECRET unset)');
      return;
    }
    const url = `${base}/api/revalidate`;
    const body = JSON.stringify({ tags, paths });
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-revalidate-secret': secret,
          },
          body,
        });
        if (res.ok) return;
        this.logger.warn(`Revalidate attempt ${attempt + 1} status ${res.status}`);
      } catch (err) {
        this.logger.warn(`Revalidate attempt ${attempt + 1} failed: ${String(err)}`);
      }
      await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
    }
  }
}

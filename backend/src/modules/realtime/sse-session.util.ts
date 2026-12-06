import type { Request, Response } from 'express';

/**
 * Idempotent SSE teardown: listen on req/res close + error, detach handlers after run.
 */
export function bindSseLifecycle(
  req: Request,
  res: Response,
  onFinalized: () => void,
): void {
  let finalized = false;
  const finalize = () => {
    if (finalized) return;
    finalized = true;
    req.off('close', finalize);
    req.off('error', finalize);
    res.off('close', finalize);
    res.off('error', finalize);
    onFinalized();
  };
  req.on('close', finalize);
  req.on('error', finalize);
  res.on('close', finalize);
  res.on('error', finalize);
}

export function sseWrite(
  res: Response,
  write: () => void,
  onBroken?: () => void,
): boolean {
  try {
    write();
    return true;
  } catch {
    onBroken?.();
    return false;
  }
}
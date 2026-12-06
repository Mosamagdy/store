import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * On-demand revalidation — POST only.
 * Requires header `x-revalidate-secret` matching REVALIDATION_SECRET.
 * Fails closed when the secret is unset.
 */
export async function POST(request: Request) {
  const expected = process.env.REVALIDATION_SECRET?.trim() ?? '';
  if (!expected) {
    return NextResponse.json(
      { message: 'REVALIDATION_SECRET is not configured' },
      { status: 503 },
    );
  }

  const provided = request.headers.get('x-revalidate-secret') ?? '';
  if (!provided || !secretsEqual(provided, expected)) {
    return NextResponse.json({ message: 'Invalid token' }, { status: 401 });
  }

  let body: { tags?: string[]; paths?: string[] } = {};
  try {
    body = (await request.json()) as { tags?: string[]; paths?: string[] };
  } catch {
    body = {};
  }

  const tags = Array.isArray(body.tags) ? body.tags : [];
  const paths = Array.isArray(body.paths) ? body.paths : [];

  for (const tag of tags) {
    if (typeof tag === 'string' && tag.trim()) revalidateTag(tag.trim(), 'max');
  }
  for (const path of paths) {
    if (typeof path === 'string' && path.trim()) revalidatePath(path.trim());
  }

  if (tags.length === 0 && paths.length === 0) {
    revalidatePath('/');
    revalidatePath('/products');
  }

  return NextResponse.json({
    revalidated: true,
    tags,
    paths,
    now: Date.now(),
  });
}

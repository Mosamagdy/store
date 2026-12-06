import { NextRequest, NextResponse } from 'next/server';

/** Lightweight Web Vitals beacon — logs metrics server-side without third-party scripts. */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (process.env.NODE_ENV === 'development') {
      console.info('[web-vitals]', body?.name, body?.value);
    }
  } catch {
    // ignore malformed payloads
  }
  return new NextResponse(null, { status: 204 });
}
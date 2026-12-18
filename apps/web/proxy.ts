import { NextResponse } from 'next/server';
import { frameAncestors } from './lib/widget';

// The browser's API address may not work from the server (in Docker it is another container),
// so API_INTERNAL_URL can point the server side elsewhere.
const API_URL = (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(
  /\/+$/,
  '',
);
const CACHE_MS = 60_000;
let cached: { at: number; header: string } | null = null;

/** Reads the allowed websites from the API, at most once a minute. */
async function allowList(): Promise<string> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.header;
  let header = frameAncestors([]);
  try {
    const response = await fetch(`${API_URL}/api/widget/config`, { signal: AbortSignal.timeout(2000) });
    if (response.ok) header = frameAncestors(((await response.json()).allowedDomains ?? []) as string[]);
  } catch {
    // API not reachable: allow this site only, so the widget fails closed.
  }
  cached = { at: Date.now(), header };
  return header;
}

/**
 * The widget page may be framed only by the websites the owner listed in Branding
 * and embed. The browser enforces it from this header; other sites see a blank frame.
 */
export async function proxy() {
  const response = NextResponse.next();
  response.headers.set('Content-Security-Policy', await allowList());
  return response;
}

export const config = { matcher: '/embed' };

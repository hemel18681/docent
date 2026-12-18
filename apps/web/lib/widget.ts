/**
 * Rules for where the chat widget may appear. The browser enforces them through
 * the Content-Security-Policy `frame-ancestors` header on /embed (see proxy.ts):
 * a site that is not on the owner's list gets a blank frame.
 */
export function frameAncestors(allowedDomains: string[]): string {
  const sources = ["'self'"];
  for (const domain of allowedDomains) {
    if (domain === 'localhost') {
      sources.push('http://localhost:*', 'http://127.0.0.1:*');
    } else if (/^[a-z0-9.-]+$/.test(domain)) {
      sources.push(`https://${domain}`);
    }
  }
  return `frame-ancestors ${sources.join(' ')}`;
}

/** The snippet the owner pastes into their website, before the closing body tag. */
export function embedCode(origin: string): string {
  return `<script src="${origin.replace(/\/+$/, '')}/widget.js" defer></script>`;
}

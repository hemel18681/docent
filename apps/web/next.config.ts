import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // A self-contained server for Docker; Vercel ignores this and deploys as usual.
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // The dev-mode badge sat on top of Sign out and the widget's question box.
  devIndicators: false,
  // The console must not be shown inside another site's frame (clickjacking).
  // /embed is the exception: proxy.ts lets the owner's own websites frame it.
  async headers() {
    return [
      {
        source: '/((?!embed).*)',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;

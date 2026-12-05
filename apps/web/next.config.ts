import path from 'node:path';
import type { NextConfig } from 'next';

// Where the Next server reaches the API. Inside the production Docker network
// the API is the service called `api` on port 3001, so the default is fixed
// and the same image runs anywhere. nginx sends /v1/* straight to the API, so
// in production this rewrite is only a fallback (for example when testing the
// web container on its own port); in development it points at the local API.
const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://localhost:3001';

const nextConfig: NextConfig = {
  // Minimal self-contained server for the Docker image.
  output: 'standalone',
  // In a monorepo the build must trace files from the repository root.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  poweredByHeader: false,

  // Proxy API calls under the web origin so cookies are first-party.
  async rewrites() {
    return [{ source: '/v1/:path*', destination: `${API_INTERNAL_URL}/v1/:path*` }];
  },

  // Headers that do not depend on the request. The Content-Security-Policy
  // needs a fresh nonce per request, so proxy.ts sets it instead.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;

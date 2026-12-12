import { installDnsFallback } from '@/server/dns-fallback';
import { createNeonAuth } from '@neondatabase/auth/next/server';

installDnsFallback();

export const auth = createNeonAuth({
  baseUrl: process.env.NEON_AUTH_BASE_URL!,
  cookies: {
    secret: process.env.NEON_AUTH_COOKIE_SECRET!,
  },
});

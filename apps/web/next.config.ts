import type { NextConfig } from 'next';
import { resolve } from 'node:path';

const nextConfig: NextConfig = {
  devIndicators: false,
  transpilePackages: ['@living-canvas/protocol', '@living-canvas/scene', '@living-canvas/teacher'],
  turbopack: {
    root: resolve(process.cwd(), '../..'),
  },
};

export default nextConfig;

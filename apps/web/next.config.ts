import type { NextConfig } from 'next';
import { resolve } from 'node:path';

const nextConfig: NextConfig = {
  devIndicators: false,
  transpilePackages: ['@living-canvas/protocol', '@living-canvas/teacher'],
  turbopack: {
    root: resolve(process.cwd(), '../..'),
    resolveAlias: {
      'three/addons/controls/OrbitControls.js': './node_modules/three/examples/jsm/controls/OrbitControls.js',
    },
  },
};

export default nextConfig;

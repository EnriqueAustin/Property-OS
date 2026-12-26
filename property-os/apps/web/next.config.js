import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Emit a self-contained server bundle (.next/standalone) so the production
  // Docker image can run the app without the full node_modules tree (audit P1).
  output: 'standalone',
  devIndicators: false,
  // In a monorepo the standalone tracer must walk up to the workspace root so
  // hoisted deps and the @repo/* workspace packages are included.
  outputFileTracingRoot: join(__dirname, '../../'),
};

export default nextConfig;

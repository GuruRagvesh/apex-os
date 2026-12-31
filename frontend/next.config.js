/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ['127.0.0.1'],
  // Required for Phase 1A of the vertical-slice migration: the Sales CRM Leads
  // slice lives at platforms/business/sales-crm/leads/, outside this app root.
  // Without this, Next 14 will not run external TS/TSX through SWC.
  // Vercel additionally needs "Include files outside the Root Directory"
  // enabled for the frontend project — that is a dashboard setting, not a repo
  // change. See platforms/business/sales-crm/leads/docs/README.md.
  experimental: {
    externalDir: true,
    // Local dev only: Next 16 writes browser console lines to .next/dev/logs for its MCP server. The dev watcher
    // (repo root, because of externalDir) sees each write as a change, which reloaded every open page about twice a second.
    mcpServer: false,
  },
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api',
  },
  // The workday widget may sit in a frame on any website (public/embed.js); it
  // only shows the time. The window where a person allows that must never be
  // framed. Every other page keeps the defaults.
  async headers() {
    return [
      { source: '/embed/workday', headers: [{ key: 'Content-Security-Policy', value: 'frame-ancestors *' }] },
      { source: '/embed/connect', headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }, { key: 'X-Frame-Options', value: 'DENY' }] },
    ];
  },
  // The old Inventory Management page is removed (owner, 29 Dec 2026). Old links and emails open the Assets page
  // straight away; a redirect here happens before any page is drawn.
  async redirects() {
    return [
      { source: '/assets', has: [{ type: 'query', key: 'tab', value: 'forms' }], destination: '/analytics/hr/assets#requests', permanent: false },
      { source: '/assets', destination: '/analytics/hr/assets#register', permanent: false },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'api.dicebear.com' },
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' },
    ],
  },
};

module.exports = nextConfig;

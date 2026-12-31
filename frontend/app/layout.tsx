import type { Metadata } from 'next';
import './globals.css';
import './night.css';
import { Providers } from '@apex/apps-web/components/providers';
import { StagingBanner } from '@apex/shared-ui/components/staging-banner';

export const metadata: Metadata = {
  title: {
    template: '%s — Apex OS',
    default: 'Apex OS — AI-Powered Business OS by TechnoEdge',
  },
  description: 'Apex OS — AI-powered Business Operating System by TechnoEdge Learning Services',
  // SVG for browser tabs; PNG/ICO for places that ignore SVG (iPhone home
  // screen, bookmarks, older browsers). Made from the same A mark as favicon.svg.
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180' },
  },
  manifest: '/manifest.webmanifest',
  other: {
    // Chromium now expects the standard PWA capability declaration. Keep the
    // Apple-specific metadata below for older iOS home-screen installations.
    'mobile-web-app-capable': 'yes',
  },
  appleWebApp: {
    capable: true,
    title: 'Apex OS',
    statusBarStyle: 'black-translucent',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning data-theme="technoedge-light" data-accent="royal-blue">
      <head>
        {/* Anti-flash: read stored theme (and the TechnoEdge Green palette, which forces light) before first paint */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var auth=JSON.parse(localStorage.getItem('apex-auth')||'null');var state=auth&&auth.state;var id=state&&state.isAuthenticated&&state.user&&state.user.id;var pref=function(key){return id?localStorage.getItem('apex-appearance:'+id+':'+key):null};var t=pref('theme-choice')==='technoedge-light'?'technoedge-light':'technoedge-green';var a='royal-blue';/* accent picker hidden 10 Dec: was pref('accent')||localStorage.getItem('apex-company-accent') */var f=pref('font-size');if(t==='technoedge-green')document.documentElement.setAttribute('data-palette','green');document.documentElement.setAttribute('data-theme','technoedge-light');if(pref('day-night')==='night')document.documentElement.setAttribute('data-mode','night');document.documentElement.setAttribute('data-accent',['royal-blue','emerald','violet','gold','crimson','slate'].includes(a)?a:'royal-blue');document.documentElement.setAttribute('data-font-size',f==='small'||f==='large'?f:'medium');document.documentElement.setAttribute('data-compact',pref('compact')==='true'?'true':'false');document.documentElement.setAttribute('data-contrast',pref('contrast')==='more'?'more':'normal');document.documentElement.setAttribute('data-motion',pref('motion')==='reduce'?'reduce':'normal');document.documentElement.setAttribute('data-sidebar-density',pref('sidebar-density')==='compact'?'compact':'comfortable');}catch(e){}})();`,
          }}
        />
      </head>
      <body suppressHydrationWarning>
        {/* Visible staging indicator — renders only when NEXT_PUBLIC_APP_ENV=staging */}
        <StagingBanner />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

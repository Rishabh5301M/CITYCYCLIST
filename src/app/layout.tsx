import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { AppShell } from '@/components/layout/app-shell';
import { SwRegister } from '@/components/layout/sw-register';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-display',
});

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-mono',
});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F2F7FC' },
    { media: '(prefers-color-scheme: dark)', color: '#0F1614' },
  ],
};

export const metadata: Metadata = {
  title: 'CityCyclist — Multi-Objective Cycling Route Intelligence',
  description:
    'Urban cycling route planning and mobility intelligence balancing speed, inhaled air pollution dose, safety, climbing effort, surface quality, and shade.',
  icons: {
    icon: [{ url: '/icons/logo-mark.png?v=2', sizes: '2048x2048', type: 'image/png' }],
    shortcut: [{ url: '/icons/logo-mark.png?v=2', sizes: '2048x2048', type: 'image/png' }],
    apple: [{ url: '/icons/logo-mark.png?v=2', sizes: '2048x2048', type: 'image/png' }],
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('citycyclist:v1:theme');if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${inter.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-canvas text-foreground font-sans antialiased">
        <SwRegister />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

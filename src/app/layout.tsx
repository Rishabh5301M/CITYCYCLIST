import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { AppShell } from '@/components/layout/app-shell';
import { SwRegister } from '@/components/layout/sw-register';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'CityCyclist — Multi-Objective Cycling Route Intelligence',
  description:
    'Urban cycling route planning and mobility intelligence balancing speed, inhaled air pollution dose, safety, climbing effort, surface quality, and shade.',
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('citycyclist:v1:theme');if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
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

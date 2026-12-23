'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MotionConfig } from 'framer-motion';
import { ArrowRight, Menu, X } from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const NAV_LINKS = [
  { href: '/planner', label: 'Planner' },
  { href: '/compare', label: 'Compare' },
  { href: '/environment', label: 'Environment' },
  { href: '/insights', label: 'Insights' },
  { href: '/saved', label: 'Saved' },
  { href: '/methodology', label: 'Methodology' },
] as const;

function CityCyclistMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={cn('h-7 w-7 shrink-0', className)}
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="8"
        fill="var(--cc-bg-elevated)"
        stroke="var(--cc-border-strong)"
        strokeWidth="1.5"
      />
      <circle cx="10" cy="21" r="4" stroke="var(--cc-accent)" strokeWidth="1.8" />
      <circle cx="22" cy="21" r="4" stroke="var(--cc-route-cleanest)" strokeWidth="1.8" />
      <path
        d="M10 21L15 11H19.5L22 21M15 11L18.5 17H12"
        stroke="var(--cc-text-primary)"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="15.5" cy="8.5" r="1.4" fill="var(--cc-accent)" />
    </svg>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col overflow-x-hidden bg-canvas text-foreground">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-50 border-b border-border/80 bg-canvas/90 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
            <Link
              href="/"
              className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground transition-opacity hover:opacity-90"
            >
              <CityCyclistMark />
              <span className="text-base">
                City<span className="text-cc-accent">Cyclist</span>
              </span>
            </Link>

            {/* Desktop Navigation */}
            <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
              {NAV_LINKS.map((link) => {
                const isActive =
                  pathname === link.href || pathname.startsWith(`${link.href}/`);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      'relative rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-elevated text-cc-accent'
                        : 'text-muted-foreground hover:bg-elevated/60 hover:text-foreground',
                    )}
                  >
                    {link.label}
                    {isActive ? (
                      <span
                        className="absolute inset-x-3 -bottom-[17px] h-[2px] rounded-full bg-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Button asChild size="sm" className="hidden sm:inline-flex">
                <Link href="/planner">
                  <span>Open Route Planner</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="md:hidden"
                onClick={() => setMobileOpen((prev) => !prev)}
                aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileOpen}
              >
                {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileOpen ? (
            <div className="border-t border-border bg-surface px-4 py-3 md:hidden">
              <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
                {NAV_LINKS.map((link) => {
                  const isActive =
                    pathname === link.href || pathname.startsWith(`${link.href}/`);
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={cn(
                        'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-elevated text-cc-accent'
                          : 'text-muted-foreground hover:bg-elevated/60 hover:text-foreground',
                      )}
                    >
                      {link.label}
                    </Link>
                  );
                })}
                <div className="pt-2">
                  <Button asChild size="sm" className="w-full">
                    <Link href="/planner">
                      <span>Open Route Planner</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              </nav>
            </div>
          ) : null}
        </header>

        {/* Main Content */}
        <main className="flex-1">{children}</main>

        {/* Global Footer */}
        <footer className="border-t border-border bg-surface/60">
          <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-sm font-semibold">
                <CityCyclistMark className="h-6 w-6" />
                <span>
                  City<span className="text-cc-accent">Cyclist</span>
                </span>
                <span className="hidden text-xs font-normal text-muted-foreground sm:inline">
                  · Urban Mobility Intelligence
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <Link href="/methodology" className="transition-colors hover:text-foreground">
                  Methodology
                </Link>
                <Link href="/diagnostics" className="transition-colors hover:text-foreground">
                  Engine Diagnostics
                </Link>
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                  className="transition-colors hover:text-foreground"
                >
                  OpenStreetMap (ODbL)
                </a>
                <a
                  href="https://open-meteo.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="transition-colors hover:text-foreground"
                >
                  Open-Meteo (Weather · CAMS · GLO-90)
                </a>
                <a
                  href="https://openaq.org/"
                  target="_blank"
                  rel="noreferrer"
                  className="transition-colors hover:text-foreground"
                >
                  OpenAQ v3
                </a>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Modelled, estimated, and cached environmental metrics are explicitly labelled. Not
              medical advice.
            </p>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}

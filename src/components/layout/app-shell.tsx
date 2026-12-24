'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MotionConfig } from 'framer-motion';
import {
  ArrowRight,
  Bookmark,
  ChevronDown,
  Compass,
  Globe,
  HelpCircle,
  MessageSquare,
  MoreHorizontal,
} from 'lucide-react';
import { HelpGuideModal } from '@/components/layout/help-guide-modal';
import { MoreMenuSheet } from '@/components/layout/more-menu-sheet';
import { ThemeToggle } from '@/components/theme-toggle';
import { BrandLogo } from '@/components/ui/brand-logo';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type DropdownId = 'explore' | 'more' | null;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [openMenu, setOpenMenu] = React.useState<DropdownId>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = React.useState(false);
  const [helpOpen, setHelpOpen] = React.useState(false);
  const [scrolled, setScrolled] = React.useState(false);
  const navRef = React.useRef<HTMLElement>(null);
  const hoverCloseTimerRef = React.useRef<number | null>(null);

  const clearHoverCloseTimer = React.useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const handleMenuEnter = React.useCallback(
    (id: Exclude<DropdownId, null>) => {
      clearHoverCloseTimer();
      setOpenMenu(id);
    },
    [clearHoverCloseTimer],
  );

  const handleMenuLeave = React.useCallback(() => {
    clearHoverCloseTimer();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setOpenMenu(null);
      hoverCloseTimerRef.current = null;
    }, 120);
  }, [clearHoverCloseTimer]);

  React.useEffect(() => () => clearHoverCloseTimer(), [clearHoverCloseTimer]);

  const isHome = pathname === '/';
  const isPlanner = pathname === '/planner' || pathname.startsWith('/planner/');
  const isCompare = pathname === '/compare' || pathname.startsWith('/compare/');
  const isExplore =
    pathname === '/environment' ||
    pathname.startsWith('/environment/') ||
    pathname === '/insights' ||
    pathname.startsWith('/insights/');
  const isSaved = pathname === '/saved' || pathname.startsWith('/saved/');
  const isMoreActive =
    pathname === '/methodology' ||
    pathname.startsWith('/methodology/') ||
    pathname === '/diagnostics' ||
    pathname.startsWith('/diagnostics/');

  const overHero = isHome && !scrolled;

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [pathname]);

  React.useEffect(() => {
    const syncThemeColor = () => {
      const isDark = document.documentElement.classList.contains('dark');
      const color = isDark ? '#0F1614' : isHome && !scrolled ? '#164DA8' : '#F2F7FC';
      let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'theme-color';
        document.head.appendChild(meta);
      }
      meta.content = color;
    };
    syncThemeColor();
    const obs = new MutationObserver(syncThemeColor);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, [isHome, scrolled]);

  React.useEffect(() => {
    setOpenMenu(null);
    setMobileMoreOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const closeMobileMore = React.useCallback(() => setMobileMoreOpen(false), []);
  const openHelp = React.useCallback(() => setHelpOpen(true), []);
  const closeHelp = React.useCallback(() => setHelpOpen(false), []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col overflow-x-clip bg-canvas text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-brand-fg"
        >
          Skip to main content
        </a>

        {/* Header: floating rounded frosted pill over `/` hero, sticky frosted bar when scrolled or on inner pages */}
        <header
          className={cn(
            'z-40 transition-all duration-200',
            isHome
              ? 'fixed inset-x-0 top-0'
              : 'glass-nav sticky top-0 border-b border-border',
            isHome && scrolled && 'glass-nav border-b border-border',
          )}
        >
          <div
            className={cn(
              'mx-auto flex items-center justify-between gap-4 transition-all duration-200',
              isPlanner
                ? 'h-14 w-full px-4'
                : overHero
                  ? 'h-14 max-w-[1200px] px-4 md:mt-3 md:h-[60px] md:rounded-2xl md:border md:border-white/25 md:bg-white/15 md:px-5 md:backdrop-blur-md md:dark:border-white/10 md:dark:bg-[#0F1614]/75'
                  : 'h-14 max-w-[1440px] px-4 md:h-16 lg:px-6',
            )}
          >
            <Link
              href="/"
              className={cn(
                'flex shrink-0 items-center gap-2.5 text-sm font-semibold tracking-tight transition-opacity hover:opacity-90',
                overHero ? 'text-white' : 'text-foreground',
              )}
            >
              <BrandLogo />
              <span className="font-display text-base">
                City
                <span className={overHero ? 'text-sky-100' : 'text-sky-accent'}>
                  Cyclist
                </span>
              </span>
            </Link>

            {/* Desktop Navigation */}
            <nav
              ref={navRef}
              aria-label="Primary navigation"
              className="hidden items-center gap-1 md:flex"
            >
              <Link
                href="/planner"
                aria-current={isPlanner ? 'page' : undefined}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  overHero
                    ? isPlanner
                      ? 'bg-white/25 text-white'
                      : 'text-white/85 hover:bg-white/15 hover:text-white'
                    : isPlanner
                      ? 'bg-[var(--brand-soft)] text-sky-accent'
                      : 'text-muted-foreground hover:bg-subtle hover:text-foreground',
                )}
              >
                Plan
              </Link>

              <Link
                href="/compare"
                aria-current={isCompare ? 'page' : undefined}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  overHero
                    ? isCompare
                      ? 'bg-white/25 text-white'
                      : 'text-white/85 hover:bg-white/15 hover:text-white'
                    : isCompare
                      ? 'bg-[var(--brand-soft)] text-sky-accent'
                      : 'text-muted-foreground hover:bg-subtle hover:text-foreground',
                )}
              >
                Compare
              </Link>

              {/* Explore Dropdown */}
              <div
                className="relative"
                onMouseEnter={() => handleMenuEnter('explore')}
                onMouseLeave={handleMenuLeave}
              >
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'explore'}
                  onClick={() => {
                    clearHoverCloseTimer();
                    setOpenMenu((m) => (m === 'explore' ? null : 'explore'));
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                    overHero
                      ? isExplore
                        ? 'bg-white/25 text-white'
                        : 'text-white/85 hover:bg-white/15 hover:text-white'
                      : isExplore
                        ? 'bg-[var(--brand-soft)] text-sky-accent'
                        : 'text-muted-foreground hover:bg-subtle hover:text-foreground',
                  )}
                >
                  <span>Explore</span>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                {openMenu === 'explore' ? (
                  <div className="absolute left-0 top-full z-50 pt-2">
                    <div
                      role="menu"
                      aria-label="Explore routes and insights"
                      className="w-48 rounded-lg border border-cc-border-strong bg-surface-popover p-1 text-foreground shadow-float"
                    >
                      <Link
                        href="/environment"
                        role="menuitem"
                        onClick={() => setOpenMenu(null)}
                        aria-current={pathname === '/environment' ? 'page' : undefined}
                        className={cn(
                          'block rounded-sm px-3 py-2 text-sm font-medium transition-colors',
                          pathname === '/environment'
                            ? 'bg-[var(--brand-soft)] text-sky-accent'
                            : 'text-foreground hover:bg-subtle',
                        )}
                      >
                        Air &amp; Weather
                      </Link>
                      <Link
                        href="/insights"
                        role="menuitem"
                        onClick={() => setOpenMenu(null)}
                        aria-current={pathname === '/insights' ? 'page' : undefined}
                        className={cn(
                          'block rounded-sm px-3 py-2 text-sm font-medium transition-colors',
                          pathname === '/insights'
                            ? 'bg-[var(--brand-soft)] text-sky-accent'
                            : 'text-foreground hover:bg-subtle',
                        )}
                      >
                        City Insights
                      </Link>
                    </div>
                  </div>
                ) : null}
              </div>

              <Link
                href="/saved"
                aria-current={isSaved ? 'page' : undefined}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  overHero
                    ? isSaved
                      ? 'bg-white/25 text-white'
                      : 'text-white/85 hover:bg-white/15 hover:text-white'
                    : isSaved
                      ? 'bg-[var(--brand-soft)] text-sky-accent'
                      : 'text-muted-foreground hover:bg-subtle hover:text-foreground',
                )}
              >
                Saved
              </Link>

              {/* More Dropdown */}
              <div
                className="relative"
                onMouseEnter={() => handleMenuEnter('more')}
                onMouseLeave={handleMenuLeave}
              >
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'more'}
                  onClick={() => {
                    clearHoverCloseTimer();
                    setOpenMenu((m) => (m === 'more' ? null : 'more'));
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                    overHero
                      ? isMoreActive
                        ? 'bg-white/25 text-white'
                        : 'text-white/85 hover:bg-white/15 hover:text-white'
                      : isMoreActive
                        ? 'bg-[var(--brand-soft)] text-sky-accent'
                        : 'text-muted-foreground hover:bg-subtle hover:text-foreground',
                  )}
                >
                  <span>More</span>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                {openMenu === 'more' ? (
                  <div className="absolute right-0 top-full z-50 pt-2">
                    <div
                      role="menu"
                      aria-label="Additional tools and documentation"
                      className="w-52 rounded-lg border border-cc-border-strong bg-surface-popover p-1 text-foreground shadow-float"
                    >
                      <Link
                        href="/methodology"
                        role="menuitem"
                        onClick={() => setOpenMenu(null)}
                        aria-current={pathname === '/methodology' ? 'page' : undefined}
                        className={cn(
                          'block rounded-sm px-3 py-2 text-sm font-medium transition-colors',
                          pathname === '/methodology'
                            ? 'bg-[var(--brand-soft)] text-sky-accent'
                            : 'text-foreground hover:bg-subtle',
                        )}
                      >
                        Methodology
                      </Link>
                      <Link
                        href="/diagnostics"
                        role="menuitem"
                        onClick={() => setOpenMenu(null)}
                        aria-current={pathname === '/diagnostics' ? 'page' : undefined}
                        className={cn(
                          'block rounded-sm px-3 py-2 text-sm font-medium transition-colors',
                          pathname === '/diagnostics'
                            ? 'bg-[var(--brand-soft)] text-sky-accent'
                            : 'text-foreground hover:bg-subtle',
                        )}
                      >
                        Engine Diagnostics
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenu(null);
                          openHelp();
                        }}
                        className="block w-full rounded-sm px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-subtle"
                      >
                        Help &amp; Quick Guide
                      </button>
                      <Link
                        href="/methodology#credits"
                        role="menuitem"
                        onClick={() => setOpenMenu(null)}
                        className="block rounded-sm px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-subtle"
                      >
                        About
                      </Link>
                    </div>
                  </div>
                ) : null}
              </div>
            </nav>

            {/* Right Controls */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {isPlanner ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="touch"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent('citycyclist:open-assistant'))
                  }
                  aria-label="Open CityCyclist AI Assistant"
                  title="Ask AI Assistant"
                  className="h-11 w-11 p-0 md:hidden"
                >
                  <MessageSquare className="h-5 w-5" aria-hidden="true" />
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="touch"
                onClick={openHelp}
                aria-label="Open help guide"
                title="Help & Quick Guide"
                className={cn(
                  'h-11 w-11 p-0 md:hidden',
                  overHero && 'text-white hover:bg-white/15 hover:text-white',
                )}
              >
                <HelpCircle className="h-5 w-5" aria-hidden="true" />
              </Button>
              <div
                className={cn(
                  'md:hidden',
                  overHero &&
                    '[&_button]:border-white/30 [&_button]:bg-white/15 [&_button]:text-white [&_button]:hover:bg-white/25',
                )}
              >
                <ThemeToggle size="touch" />
              </div>
              <div
                className={cn(
                  'hidden md:block',
                  overHero &&
                    '[&_button]:rounded-full [&_button]:border-white/30 [&_button]:bg-white/15 [&_button]:text-white [&_button]:hover:bg-white/25',
                )}
              >
                <ThemeToggle size="icon" />
              </div>
              {!isPlanner ? (
                overHero ? (
                  <Link
                    href="/planner"
                    className="hidden h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#141921] shadow-sm transition-colors hover:bg-white/90 md:inline-flex dark:bg-[#0D9488] dark:text-[#F0FDF9] dark:hover:bg-[#0F766E]"
                  >
                    <span>Open Planner</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ) : (
                  <Button asChild size="sm" className="hidden rounded-full px-4 md:inline-flex">
                    <Link href="/planner">
                      <span>Open Planner</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                )
              ) : null}
            </div>
          </div>

          {/* Mobile Explore Segmented Switcher (/environment & /insights) */}
          {isExplore ? (
            <div className="border-t border-border bg-subtle px-4 py-2 md:hidden">
              <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-surface-solid p-0.5">
                <Link
                  href="/environment"
                  aria-current={pathname === '/environment' ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[38px] items-center justify-center rounded-sm text-xs font-medium transition-colors',
                    pathname === '/environment'
                      ? 'bg-brand text-brand-fg'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Air &amp; Weather
                </Link>
                <Link
                  href="/insights"
                  aria-current={pathname === '/insights' ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[38px] items-center justify-center rounded-sm text-xs font-medium transition-colors',
                    pathname === '/insights'
                      ? 'bg-brand text-brand-fg'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  City Insights
                </Link>
              </div>
            </div>
          ) : null}
        </header>

        {/* Main Content */}
        <main
          id="main-content"
          className={cn('flex-1', isPlanner ? 'pb-16 md:pb-0' : '')}
        >
          {children}
        </main>

        {/* Calm Footer (hidden on /planner) */}
        {!isPlanner ? (
          <footer className="border-t border-border bg-surface-solid pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
            <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-6 lg:px-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <BrandLogo className="h-6 w-6" />
                  <span className="font-display">
                    City<span className="text-sky-accent">Cyclist</span>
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
                    Open-Meteo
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

              <div className="mt-3 flex flex-col gap-1 border-t border-[var(--border-default)] pt-3 text-xs text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between">
                <p>
                  © 2026 CityCyclist · Developed by{' '}
                  <span className="font-medium text-[var(--text-secondary)]">Rishabh Ghosh</span>{' '}
                  &amp;{' '}
                  <span className="font-medium text-[var(--text-secondary)]">Jaideep Tripathy</span>
                </p>
                <p className="text-[11px]">
                  UrbanForge 2026 · Open data &amp; routing attribution above
                </p>
              </div>
            </div>
          </footer>
        ) : null}

        {/* Mobile Fixed Bottom Navigation (4 destinations) */}
        <nav
          aria-label="Mobile bottom navigation"
          className="glass-nav fixed inset-x-0 bottom-0 z-40 border-t border-border pb-safe md:hidden"
        >
          <div className="grid min-h-[64px] grid-cols-4 items-center px-1">
            <Link
              href="/planner"
              aria-current={isPlanner ? 'page' : undefined}
              className={cn(
                'flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-colors',
                isPlanner ? 'text-sky-accent' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Compass className="h-5 w-5" aria-hidden="true" />
              <span>Plan</span>
            </Link>

            <Link
              href="/environment"
              aria-current={isExplore ? 'page' : undefined}
              className={cn(
                'flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-colors',
                isExplore ? 'text-sky-accent' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Globe className="h-5 w-5" aria-hidden="true" />
              <span>Explore</span>
            </Link>

            <Link
              href="/saved"
              aria-current={isSaved ? 'page' : undefined}
              className={cn(
                'flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-colors',
                isSaved ? 'text-sky-accent' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Bookmark className="h-5 w-5" aria-hidden="true" />
              <span>Saved</span>
            </Link>

            <button
              type="button"
              onClick={() => setMobileMoreOpen(true)}
              aria-expanded={mobileMoreOpen}
              aria-haspopup="dialog"
              className={cn(
                'flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-colors',
                mobileMoreOpen || isCompare || isMoreActive
                  ? 'text-sky-accent'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
              <span>More</span>
            </button>
          </div>
        </nav>

        <MoreMenuSheet
          open={mobileMoreOpen}
          onClose={closeMobileMore}
          onOpenHelp={openHelp}
        />
        <HelpGuideModal open={helpOpen} onClose={closeHelp} />
      </div>
    </MotionConfig>
  );
}

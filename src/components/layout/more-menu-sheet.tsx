'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BookOpen,
  GitCompare,
  HelpCircle,
  ShieldAlert,
  X,
} from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface MoreMenuSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenHelp: () => void;
}

const SHEET_LINKS = [
  { href: '/compare', label: 'Compare Routes', icon: GitCompare },
  { href: '/methodology', label: 'Methodology', icon: BookOpen },
  { href: '/diagnostics', label: 'Engine Diagnostics', icon: Activity },
] as const;

export function MoreMenuSheet({ open, onClose, onOpenHelp }: MoreMenuSheetProps) {
  const pathname = usePathname();
  const closeRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    onClose();
  }, [pathname, onClose]);

  React.useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/45 md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="More navigation options"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full rounded-t-[16px] border-t border-cc-border-strong bg-surface p-4 pb-safe shadow-float">
        <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
          <span className="text-sm font-semibold text-foreground">More</span>
          <Button
            ref={closeRef}
            type="button"
            variant="ghost"
            size="touch"
            onClick={onClose}
            aria-label="Close more menu"
            className="h-11 w-11 p-0"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        <nav aria-label="Secondary mobile navigation" className="space-y-1">
          {SHEET_LINKS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-[44px] items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors',
                  active
                    ? 'bg-[var(--brand-soft)] text-brand'
                    : 'text-foreground hover:bg-subtle',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenHelp();
            }}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-md px-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-subtle"
          >
            <HelpCircle className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <span>Help &amp; Quick Guide</span>
          </button>
        </nav>

        <div className="mt-3 flex min-h-[44px] items-center justify-between rounded-md border border-border bg-subtle px-3 py-2">
          <span className="text-sm font-medium text-foreground">Appearance</span>
          <ThemeToggle size="touch" />
        </div>

        <div className="mt-3 flex items-start gap-2 rounded-md border border-border bg-subtle px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span>Plan before riding; stop safely before checking your phone.</span>
        </div>
      </div>
    </div>
  );
}

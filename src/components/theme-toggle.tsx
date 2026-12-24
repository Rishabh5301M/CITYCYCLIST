'use client';

import * as React from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LOCAL_STORAGE_KEYS } from '@/lib/constants';

export interface ThemeToggleProps {
  size?: 'icon' | 'touch';
}

export function ThemeToggle({ size = 'icon' }: ThemeToggleProps) {
  const [theme, setTheme] = React.useState<'light' | 'dark'>('light');

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LOCAL_STORAGE_KEYS.theme);
      const isDark = saved === 'dark' || document.documentElement.classList.contains('dark');
      document.documentElement.classList.toggle('dark', isDark);
      setTheme(isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors in restricted browser contexts.
    }
  }, []);

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEYS.theme, next);
    } catch {
      // Ignore storage errors.
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      className={size === 'touch' ? 'h-11 w-11 p-0' : undefined}
    >
      {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </Button>
  );
}

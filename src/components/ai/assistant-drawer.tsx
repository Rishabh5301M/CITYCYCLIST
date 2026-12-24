'use client';

import * as React from 'react';
import { Loader2, MessageSquare, Send, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type {
  AssistantDepartureWindow,
  AssistantResponse,
  AssistantRouteSummary,
  AssistantToolAction,
} from '@/lib/ai/assistant';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  modeLabel?: string;
  actions?: AssistantToolAction[];
  facts?: string[];
  disclaimer?: string;
}

interface AssistantDrawerProps {
  page: 'planner' | 'compare' | 'saved';
  city?: string;
  selectedRouteId?: string | null;
  envProvenance?: string;
  openAqStatus?: string;
  routes?: AssistantRouteSummary[];
  departureWindows?: AssistantDepartureWindow[];
  onExecuteAction?: (action: AssistantToolAction) => void;
}

const QUICK_PROMPTS = [
  'Prioritize clean air & safety',
  "I'm a beginner, avoid busy roads and steep climbs",
  'Why is the lowest exposure route longer?',
  'Best time to depart today?',
  'Summarize trip report',
];

export function AssistantDrawer({
  page,
  city,
  selectedRouteId,
  envProvenance,
  openAqStatus,
  routes = [],
  departureWindows = [],
  onExecuteAction,
}: AssistantDrawerProps) {
  const [open, setOpen] = React.useState(false);
  const [input, setInput] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [modeLabel, setModeLabel] = React.useState<string>('Checking mode…');
  const [messages, setMessages] = React.useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask to adjust route priorities, explain why a route differs from Fastest, summarize the active trip report, or find the best forecast departure hour.',
      disclaimer: 'All numbers come from CityCyclist route and weather calculations.',
    },
  ]);

  React.useEffect(() => {
    if (!open) return;
    void fetch('/api/ai/assistant')
      .then((r) => (r.ok ? (r.json() as Promise<{ modeLabel?: string }>) : null))
      .then((j) => {
        if (j?.modeLabel) setModeLabel(j.modeLabel);
      })
      .catch(() => setModeLabel('Local deterministic mode (no LLM key configured)'));
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  React.useEffect(() => {
    const onOpenAssistant = () => setOpen(true);
    window.addEventListener('citycyclist:open-assistant', onOpenAssistant);
    return () => window.removeEventListener('citycyclist:open-assistant', onOpenAssistant);
  }, []);

  const sendMessage = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          context: {
            page,
            city,
            selectedRouteId: selectedRouteId ?? null,
            envProvenance,
            openAqStatus,
            routes,
            departureWindows,
          },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AssistantResponse;
      setModeLabel(data.modeLabel);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          modeLabel: data.modeLabel,
          actions: data.actions,
          facts: data.groundedFactsUsed,
          disclaimer: data.disclaimer,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: `Assistant request failed (${err instanceof Error ? err.message : String(err)}). No routes were modified.`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const isFallbackMode = /deterministic|no llm key/i.test(modeLabel);
  const triggerVisibility = page === 'planner' ? 'hidden md:inline-flex' : 'inline-flex';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${triggerVisibility} fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-40 min-h-[44px] items-center gap-2 rounded-full border border-cc-border-strong bg-surface-popover px-4 text-xs font-semibold text-foreground shadow-float transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] md:bottom-5 md:right-5`}
        aria-label="Open CityCyclist AI Assistant"
      >
        <MessageSquare className="h-4 w-4 text-sky-accent" strokeWidth={1.5} />
        <span>Ask AI</span>
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 bg-black/45"
          role="dialog"
          aria-modal="true"
          aria-label="CityCyclist AI Assistant"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="fixed inset-x-0 bottom-0 flex h-[min(88dvh,100dvh)] max-h-dvh flex-col overflow-hidden rounded-t-2xl border-t border-border bg-surface-solid shadow-float md:inset-y-0 md:left-auto md:right-0 md:h-dvh md:w-[400px] md:rounded-none md:border-l md:border-t-0">
            {/* Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <MessageSquare
                    className="h-4 w-4 shrink-0 text-sky-accent"
                    strokeWidth={1.5}
                  />
                  <span>CityCyclist Assistant</span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge variant={isFallbackMode ? 'estimated' : 'measured'}>
                    {isFallbackMode ? 'Deterministic mode' : 'LLM tool-calling'}
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">{modeLabel}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                aria-label="Close AI Assistant"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Quick prompt chips */}
            <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-border bg-subtle px-4 py-2.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void sendMessage(q)}
                  className="min-h-[32px] rounded-full border border-border bg-surface-solid px-3 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-sky-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 text-xs">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg border p-3 ${
                    m.role === 'user'
                      ? 'ml-8 border-sky-accent/40 bg-[var(--brand-soft)] text-foreground'
                      : 'mr-4 border-border bg-subtle text-foreground'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  {m.facts && m.facts.length > 0 ? (
                    <div className="mt-2 space-y-0.5 rounded-md border border-border bg-surface-solid px-2.5 py-2 font-mono text-[11px] text-muted-foreground">
                      {m.facts.map((f, i) => (
                        <div key={i}>• {f}</div>
                      ))}
                    </div>
                  ) : null}
                  {m.actions && m.actions.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {m.actions.map((act, idx) => (
                        <Button
                          key={idx}
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            onExecuteAction?.(act);
                          }}
                        >
                          {act.label}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                  {m.disclaimer ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">Grounded</Badge>
                      <span className="text-[11px] text-muted-foreground">{m.disclaimer}</span>
                    </div>
                  ) : null}
                </div>
              ))}
              {loading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-accent" />
                  <span>Analyzing route metrics…</span>
                </div>
              ) : null}
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="flex shrink-0 items-center gap-2 border-t border-border bg-surface-solid px-3 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about routes, weights, PM₂.₅, or departure…"
                className="min-h-[44px] flex-1 rounded-md border border-border bg-subtle px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              />
              <Button
                type="submit"
                size="touch"
                variant="primary"
                disabled={loading || !input.trim()}
                aria-label="Send message"
              >
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}

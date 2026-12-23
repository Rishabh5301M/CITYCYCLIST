'use client';

import * as React from 'react';
import { Bot, Loader2, Send, Sparkles, X } from 'lucide-react';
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
  'Why is the cleanest route longer?',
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
  const [modeLabel, setModeLabel] = React.useState<string>('Checking mode...');
  const [messages, setMessages] = React.useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask me to adjust routing weights, explain why a route differs from Fastest, summarize your active trip report, or highlight the best forecast departure window.',
      disclaimer: 'All numbers come strictly from CityCyclist deterministic engines.',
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

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-primary/50 bg-surface px-4 py-2.5 text-xs font-semibold text-cc-accent shadow-panel transition-colors hover:bg-elevated"
        aria-label="Open CityCyclist AI Assistant"
      >
        <Sparkles className="h-4 w-4" />
        <span>Ask AI</span>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]">
          <div className="flex h-full w-full max-w-md flex-col border-l border-border bg-surface shadow-panel">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-border p-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Bot className="h-4 w-4 text-cc-accent" />
                  <span>CityCyclist AI Assistant</span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">{modeLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-elevated hover:text-foreground"
                aria-label="Close AI Assistant"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Quick Prompt Chips */}
            <div className="flex flex-wrap gap-1.5 border-b border-border bg-elevated/40 px-4 py-2.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void sendMessage(q)}
                  className="rounded-full border border-border bg-surface px-2.5 py-1 text-[10px] text-muted-foreground hover:border-primary/60 hover:text-cc-accent"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl border p-3 ${
                    m.role === 'user'
                      ? 'ml-8 border-primary/40 bg-primary/10 text-foreground'
                      : 'mr-4 border-border bg-elevated text-foreground'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  {m.facts && m.facts.length > 0 ? (
                    <div className="mt-2 space-y-0.5 rounded-lg bg-surface/80 px-2 py-1.5 font-mono text-[10px] text-muted-foreground">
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
                          className="h-7 px-2.5 text-[11px]"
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
                    <div className="mt-2 flex items-center gap-1.5">
                      <Badge variant="outline" className="px-1.5 py-0 text-[9px]">
                        Grounded
                      </Badge>
                      <span className="text-[10px] text-muted-foreground">{m.disclaimer}</span>
                    </div>
                  ) : null}
                </div>
              ))}
              {loading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-cc-accent" />
                  <span>Analyzing deterministic metrics...</span>
                </div>
              ) : null}
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="flex items-center gap-2 border-t border-border p-3"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about routes, weights, PM2.5, or departure..."
                className="flex-1 rounded-lg border border-border bg-elevated px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              <Button type="submit" size="sm" disabled={loading || !input.trim()}>
                <Send className="h-3.5 w-3.5" />
              </Button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}

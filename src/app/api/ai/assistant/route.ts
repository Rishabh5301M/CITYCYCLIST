import { NextResponse } from 'next/server';
import {
  assistantRequestSchema,
  assistantToolActionSchema,
  runDeterministicAssistant,
  type AssistantResponse,
} from '@/lib/ai/assistant';
import { getServerEnv } from '@/lib/env';
import { z } from 'zod';

export const runtime = 'nodejs';

const llmStructuredOutputSchema = z.object({
  reply: z.string().min(1).max(1600),
  actions: z.array(assistantToolActionSchema).max(3).default([]),
  groundedFactsUsed: z.array(z.string()).max(6).default([]),
});

function buildSystemPrompt(contextJson: string): string {
  return [
    'You are the grounded CityCyclist assistant for cycling route intelligence.',
    'STRICT RULE: NEVER invent distances, PM2.5 readings, AQI values, travel times, or routes.',
    'Use ONLY the numeric facts provided in CONTEXT_JSON below.',
    'If a metric is null or missing, state explicitly that it is unavailable.',
    'Respond strictly with a single JSON object matching:',
    '{ "reply": string, "actions": [{ "tool": "apply_route_preferences" | "explain_route_comparison" | "recommend_departure_window" | "generate_trip_report" | "modify_alternative_route", ... }], "groundedFactsUsed": string[] }',
    `CONTEXT_JSON:\n${contextJson}`,
  ].join('\n');
}

async function callGemini(apiKey: string, userMessage: string, contextJson: string): Promise<AssistantResponse | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: buildSystemPrompt(contextJson) }] },
      contents: [{ role: 'user', parts: [{ text: userMessage }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return null;
  const parsed = llmStructuredOutputSchema.safeParse(JSON.parse(text));
  if (!parsed.success) return null;
  return {
    mode: 'gemini',
    modeLabel: 'Gemini API (grounded tool-calling)',
    reply: parsed.data.reply,
    actions: parsed.data.actions,
    groundedFactsUsed: parsed.data.groundedFactsUsed,
    disclaimer:
      'Grounded strictly in deterministic CityCyclist engine outputs. Lower estimated inhaled exposure is not medical advice.',
  };
}

async function callOpenAi(apiKey: string, userMessage: string, contextJson: string): Promise<AssistantResponse | null> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: buildSystemPrompt(contextJson) },
        { role: 'user', content: userMessage },
      ],
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content;
  if (!text) return null;
  const parsed = llmStructuredOutputSchema.safeParse(JSON.parse(text));
  if (!parsed.success) return null;
  return {
    mode: 'openai',
    modeLabel: 'OpenAI API (grounded tool-calling)',
    reply: parsed.data.reply,
    actions: parsed.data.actions,
    groundedFactsUsed: parsed.data.groundedFactsUsed,
    disclaimer:
      'Grounded strictly in deterministic CityCyclist engine outputs. Lower estimated inhaled exposure is not medical advice.',
  };
}

export async function GET() {
  const env = getServerEnv();
  const mode = env.geminiApiKey ? 'gemini' : env.openaiApiKey ? 'openai' : 'deterministic';
  return NextResponse.json({
    status: 'ok',
    mode,
    modeLabel:
      mode === 'gemini'
        ? 'Gemini API configured (server-side)'
        : mode === 'openai'
          ? 'OpenAI API configured (server-side)'
          : 'Local deterministic mode (no LLM key configured)',
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = assistantRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid assistant request payload.', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const env = getServerEnv();
  const contextJson = JSON.stringify(parsed.data.context);
  const hadLlmKey = Boolean(env.geminiApiKey || env.openaiApiKey);
  let llmAttemptedAndFailed = false;

  try {
    if (env.geminiApiKey) {
      const llmRes = await callGemini(env.geminiApiKey, parsed.data.message, contextJson);
      if (llmRes) return NextResponse.json(llmRes);
      llmAttemptedAndFailed = true;
    }
    if (env.openaiApiKey) {
      const llmRes = await callOpenAi(env.openaiApiKey, parsed.data.message, contextJson);
      if (llmRes) return NextResponse.json(llmRes);
      llmAttemptedAndFailed = true;
    }
  } catch {
    llmAttemptedAndFailed = hadLlmKey;
  }

  const fallback = runDeterministicAssistant(parsed.data);
  if (llmAttemptedAndFailed) {
    return NextResponse.json({
      ...fallback,
      modeLabel: 'Local deterministic fallback (LLM request failed)',
    });
  }
  return NextResponse.json(fallback);
}

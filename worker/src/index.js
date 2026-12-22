// Campak-Campak AI helper — a Cloudflare Worker that keeps the OpenAI API key off the public website.
//
//   POST /suggest  { craving, recipes: [...] }      → { message, picks: [{ id, reason }] }
//   POST /chat     { messages: [{ role, content }], draft, hasPhoto, asked: [questionIds] }
//                  → { reply, asking, skipped, ready, changes }   (Petom's recipe interview, lines from js/petom-script.js)
//
// The key comes from the OPENAI_API_KEY secret (`npx wrangler secret put OPENAI_API_KEY`).
// The model comes from OPENAI_MODEL in wrangler.toml.
import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import { z } from "zod";
import { SUGGEST_SYSTEM, CHAT_SYSTEM, DEFAULT_MODEL, suggestUserMessage, chatUserMessage } from "../../js/ai-prompts.js";
import { CATEGORIES, CUISINES, SPICE_LEVELS } from "../../js/constants.js";

const MAX_BODY_BYTES = 60_000;
const MAX_RECIPES = 150;

// ---------- Output schemas (enforced with OpenAI structured outputs) ----------

const SuggestOut = z.object({
  message: z.string(),
  picks: z.array(z.object({ id: z.string(), reason: z.string() })),
});

const DraftOut = z.object({
  title: z.string().nullable(),
  cookName: z.string().nullable(),
  category: z.string().nullable(),
  cuisine: z.string().nullable(),
  spice: z.string().nullable(),
  description: z.string().nullable(),
  servings: z.number().nullable(),
  prepMins: z.number().nullable(),
  cookMins: z.number().nullable(),
  ingredients: z.array(z.string()).nullable(),
  steps: z.array(z.object({ title: z.string(), text: z.string() })).nullable(),
  note: z.string().nullable(),
});

const ChatOut = z.object({
  reply: z.string(),
  asking: z.string(),
  skipped: z.array(z.string()),
  ready: z.boolean(),
  changes: DraftOut,
});

// ---------- Input validation ----------

const str = (max) => z.string().trim().max(max);

const SuggestIn = z.object({
  craving: str(300).default(""),
  recipes: z
    .array(
      z.object({
        id: str(64),
        title: str(120),
        category: str(40).optional(),
        cuisine: str(40).optional(),
        spice: str(40).optional(),
        totalMins: z.number().int().min(0).max(10000).optional(),
        fromMom: z.boolean().optional(),
        ingredients: z.array(str(200)).max(30).optional(),
      })
    )
    .min(1)
    .max(MAX_RECIPES),
});

const ChatIn = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: str(2000).min(1) }))
    .min(1)
    .max(40)
    .refine((m) => m.at(-1).role === "user", "The last message must be from the cook."),
  hasPhoto: z.boolean().default(false),
  asked: z.array(str(40)).max(60).default([]),
  draft: z
    .object({
      title: str(120).nullish(),
      cookName: str(60).nullish(),
      category: str(40).nullish(),
      cuisine: str(40).nullish(),
      spice: str(40).nullish(),
      description: str(300).nullish(),
      servings: z.number().min(0).max(100).nullish(),
      prepMins: z.number().min(0).max(10000).nullish(),
      cookMins: z.number().min(0).max(10000).nullish(),
      ingredients: z.array(str(200)).max(80).default([]),
      steps: z.array(z.object({ title: str(80).default(""), text: str(2000) })).max(40).default([]),
      note: str(1000).nullish(),
    })
    .default({}),
});

// ---------- Handlers ----------

async function ask(client, model, { system, user, history = [], schema, name, maxTokens }) {
  const completion = await client.chat.completions.parse({
    model,
    // Reasoning models spend part of this budget thinking, so keep it generous.
    max_completion_tokens: maxTokens,
    messages: [
      { role: "system", content: system },
      ...history,
      { role: "user", content: user },
    ],
    response_format: zodResponseFormat(schema, name),
  });
  const choice = completion.choices[0];
  if (choice?.message?.refusal) throw new HttpError(422, "The AI couldn't help with that one. Try rewording it.");
  if (choice?.finish_reason === "length") throw new HttpError(502, "The AI's answer was cut short. Please try again.");
  if (!choice?.message?.parsed) throw new HttpError(502, "The AI's answer couldn't be read. Please try again.");
  return choice.message.parsed;
}

async function suggest(client, model, input) {
  const craving = input.craving;
  const out = await ask(client, model, {
    system: SUGGEST_SYSTEM,
    user: suggestUserMessage(input.recipes, craving),
    schema: SuggestOut,
    name: "suggestions",
    maxTokens: 6000,
  });
  // Drop anything the model returned that isn't a real recipe id.
  const ids = new Set(input.recipes.map((r) => r.id));
  out.picks = out.picks.filter((p) => ids.has(p.id)).slice(0, 3);
  return out;
}

const clip = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const whole = (v, max) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.round(v)) : null);
const oneOf = (v, list) => (list.includes(v) ? v : null);

async function chat(client, model, input) {
  const history = input.messages.slice(0, -1);
  const last = input.messages.at(-1);
  const out = await ask(client, model, {
    system: CHAT_SYSTEM,
    history,
    user: chatUserMessage(input.draft, input.hasPhoto, last.content, input.asked),
    schema: ChatOut,
    name: "petom_turn",
    maxTokens: 12000,
  });
  const d = out.changes;
  return {
    reply: out.reply.slice(0, 1500),
    asking: out.asking.trim().slice(0, 40),
    skipped: out.skipped.map((x) => x.trim().slice(0, 40)).slice(0, 40),
    ready: !!out.ready,
    // Only what changed this turn; null = unchanged.
    changes: {
      title: clip(d.title, 120),
      cookName: clip(d.cookName, 60),
      category: oneOf(d.category, CATEGORIES),
      cuisine: oneOf(d.cuisine, CUISINES),
      spice: oneOf(d.spice, SPICE_LEVELS),
      description: clip(d.description, 300),
      servings: whole(d.servings, 100),
      prepMins: whole(d.prepMins, 10000),
      cookMins: whole(d.cookMins, 10000),
      ingredients: d.ingredients ? d.ingredients.map((i) => i.trim().slice(0, 200)).filter(Boolean).slice(0, 80) : null,
      steps: d.steps
        ? d.steps
            .map((st) => ({ title: st.title.trim().slice(0, 80), text: st.text.trim().slice(0, 2000) }))
            .filter((st) => st.text)
            .slice(0, 40)
        : null,
      note: clip(d.note, 1000),
    },
  };
}

// ---------- HTTP plumbing ----------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function corsHeaders(origin, env) {
  const allowed = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ok = !!origin && allowed.includes(origin);
  const headers = { "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" };
  if (ok) headers["Access-Control-Allow-Origin"] = origin;
  return { headers, ok };
}

const json = (status, body, headers) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request.headers.get("Origin"), env);

    if (request.method === "OPTIONS") return new Response(null, { status: cors.ok ? 204 : 403, headers: cors.headers });
    if (url.pathname === "/" && request.method === "GET") return json(200, { ok: true, configured: !!env.OPENAI_API_KEY }, cors.headers);
    if (request.method !== "POST") return json(405, { error: "Use POST." }, cors.headers);
    if (!cors.ok) return json(403, { error: "This website isn't allowed to use the AI helper. Check ALLOWED_ORIGINS." }, cors.headers);
    if (!env.OPENAI_API_KEY) return json(500, { error: "The AI helper has no API key yet." }, cors.headers);

    try {
      if (env.LIMITER) {
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const { success } = await env.LIMITER.limit({ key: ip });
        if (!success) throw new HttpError(429, "That's a lot of questions! Please wait a minute and try again.");
      }

      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) throw new HttpError(413, "That's too much text for one request.");
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        throw new HttpError(400, "Request body must be JSON.");
      }

      const client = new OpenAI({ apiKey: env.OPENAI_API_KEY, maxRetries: 1, timeout: 60_000 });
      const model = env.OPENAI_MODEL || DEFAULT_MODEL;

      if (url.pathname === "/suggest") {
        const input = SuggestIn.safeParse(body);
        if (!input.success) throw new HttpError(400, "Invalid suggestion request.");
        return json(200, await suggest(client, model, input.data), cors.headers);
      }
      if (url.pathname === "/chat") {
        const input = ChatIn.safeParse(body);
        if (!input.success) throw new HttpError(400, "Invalid chat request.");
        return json(200, await chat(client, model, input.data), cors.headers);
      }
      throw new HttpError(404, "Unknown endpoint.");
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, { error: err.message }, cors.headers);
      if (err instanceof OpenAI.AuthenticationError) {
        console.error("OpenAI auth failed — check the OPENAI_API_KEY secret");
        return json(500, { error: "The AI helper's API key isn't working." }, cors.headers);
      }
      if (err instanceof OpenAI.RateLimitError) {
        // 429 covers both "too many requests" and "out of credit" (code: insufficient_quota).
        console.error("OpenAI rate limit / quota", err.code, err.message);
        const outOfCredit = err.code === "insufficient_quota";
        return json(429, { error: outOfCredit ? "The AI helper is resting for today. Please try again later." : "The AI is busy right now. Please try again shortly." }, cors.headers);
      }
      if (err instanceof OpenAI.APIError) {
        console.error("OpenAI API error", err.status, err.code, err.message);
        return json(502, { error: "The AI couldn't answer right now. Please try again." }, cors.headers);
      }
      console.error(err);
      return json(500, { error: "Something went wrong in the AI helper." }, cors.headers);
    }
  },
};

// Calls the Campak-Campak AI helper.
//
// Normal mode: the site calls your Cloudflare Worker (AI_ENDPOINT), which holds the OpenAI key.
// Local test mode: only on localhost and only while AI_ENDPOINT is empty. A small panel lets you
// paste your OpenAI key, which is kept in this tab's sessionStorage and sent straight to OpenAI.
// The panel never appears on the published site.
import { AI_ENDPOINT } from "./ai-config.js";
import { SUGGEST_SYSTEM, CHAT_SYSTEM, DEFAULT_MODEL, suggestUserMessage, chatUserMessage } from "./ai-prompts.js";
import { CATEGORIES, CUISINES, SPICE_LEVELS } from "./constants.js";

const base = String(AI_ENDPOINT || "").trim().replace(/\/+$/, "");
const hasWorker = /^https?:\/\//.test(base) && !base.includes("<");

const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const testModeAvailable = !hasWorker && isLocal;

const KEY_STORE = "campak:test-openai-key";
const MODEL_STORE = "campak:test-openai-model";
const session = {
  get: (k) => {
    try {
      return sessionStorage.getItem(k) || "";
    } catch {
      return "";
    }
  },
  set: (k, v) => {
    try {
      v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k);
    } catch {}
  },
};

const testKey = testModeAvailable ? session.get(KEY_STORE) : "";
const testModel = session.get(MODEL_STORE) || DEFAULT_MODEL;

export const aiEnabled = hasWorker || !!testKey;

export async function callAI(path, body) {
  if (hasWorker) return callWorker(path, body);
  if (testKey) return callOpenAIDirect(path, body);
  throw new Error("The AI helper isn't set up yet.");
}

async function callWorker(path, body) {
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Couldn't reach the AI helper. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "The AI couldn't answer right now. Please try again.");
  return data;
}

// ---------- Local test mode: browser → OpenAI ----------

const nullable = (type) => ({ type: [type, "null"] });
const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const SCHEMAS = {
  "/suggest": {
    name: "suggestions",
    schema: obj({
      message: { type: "string" },
      picks: { type: "array", items: obj({ id: { type: "string" }, reason: { type: "string" } }) },
    }),
  },
  "/chat": {
    name: "petom_turn",
    schema: obj({
      reply: { type: "string" },
      asking: { type: "string" },
      skipped: { type: "array", items: { type: "string" } },
      ready: { type: "boolean" },
      changes: obj({
        title: nullable("string"),
        cookName: nullable("string"),
        category: nullable("string"),
        cuisine: nullable("string"),
        spice: nullable("string"),
        description: nullable("string"),
        servings: nullable("number"),
        prepMins: nullable("number"),
        cookMins: nullable("number"),
        ingredients: { type: ["array", "null"], items: { type: "string" } },
        steps: { type: ["array", "null"], items: obj({ title: { type: "string" }, text: { type: "string" } }) },
        note: nullable("string"),
      }),
    }),
  },
};

async function callOpenAIDirect(path, body) {
  const isSuggest = path === "/suggest";
  const { name, schema } = SCHEMAS[path];
  const messages = isSuggest
    ? [
        { role: "system", content: SUGGEST_SYSTEM },
        { role: "user", content: suggestUserMessage(body.recipes, body.craving) },
      ]
    : [
        { role: "system", content: CHAT_SYSTEM },
        ...body.messages.slice(0, -1),
        { role: "user", content: chatUserMessage(body.draft, body.hasPhoto, body.messages.at(-1).content, body.asked) },
      ];
  let res;
  try {
    res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${testKey}` },
      body: JSON.stringify({
        model: testModel,
        max_completion_tokens: isSuggest ? 6000 : 12000,
        messages,
        response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
      }),
    });
  } catch {
    throw new Error("Couldn't reach OpenAI. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Test mode: show OpenAI's own message so problems (bad key, unknown model, no credit) are easy to fix.
    const msg = data?.error?.message || `HTTP ${res.status}`;
    console.error("OpenAI error", res.status, data);
    throw new Error(`OpenAI: ${msg}`);
  }
  const choice = data.choices?.[0];
  if (choice?.message?.refusal) throw new Error("The AI couldn't help with that one. Try rewording it.");
  if (choice?.finish_reason === "length") throw new Error("The AI's answer was cut short. Please try again.");
  let out;
  try {
    out = JSON.parse(choice?.message?.content || "");
  } catch {
    throw new Error("The AI's answer couldn't be read. Please try again.");
  }
  logUsage(path, data.usage);
  if (isSuggest) {
    const ids = new Set(body.recipes.map((r) => r.id));
    out.picks = (out.picks || []).filter((p) => ids.has(p.id)).slice(0, 3);
  } else {
    // Same clean-up the Worker does: only valid list values.
    const d = out.changes || {};
    if (!CATEGORIES.includes(d.category)) d.category = null;
    if (!CUISINES.includes(d.cuisine)) d.cuisine = null;
    if (!SPICE_LEVELS.includes(d.spice)) d.spice = null;
  }
  return out;
}

// Test mode: print each reply's token use, and the running total for this tab, in the browser console.
let totalTokens = 0;
function logUsage(path, u = {}) {
  totalTokens += u.total_tokens || 0;
  const cached = u.prompt_tokens_details?.cached_tokens ?? 0;
  const reasoning = u.completion_tokens_details?.reasoning_tokens ?? 0;
  console.info(
    `[AI test mode] ${path} · ${testModel} · in ${u.prompt_tokens ?? "?"} (cached ${cached}) · out ${u.completion_tokens ?? "?"} (thinking ${reasoning}) · this reply ${u.total_tokens ?? "?"} · tab total ${totalTokens}`
  );
}

// ---------- Test-mode panel ----------

function mountTestPanel() {
  const panel = document.createElement("details");
  panel.className = "ai-test-panel";
  if (!testKey) panel.open = true;
  panel.innerHTML = `
    <summary><span class="icon icon-sm" aria-hidden="true">science</span> AI test mode <span class="ai-test-status"></span></summary>
    <form class="ai-test-form">
      <p>Local testing only — this box never appears on the published site. The key stays in this browser tab and is cleared when you close it.</p>
      <label class="field-label" for="ai-test-key">OpenAI API key</label>
      <input class="input" id="ai-test-key" type="password" autocomplete="off" spellcheck="false" placeholder="sk-…">
      <label class="field-label" for="ai-test-model">Model</label>
      <input class="input" id="ai-test-model" autocomplete="off" spellcheck="false">
      <div class="ai-test-actions">
        <button type="button" class="btn btn-outline btn-sm" data-clear>Clear key</button>
        <button type="submit" class="btn btn-primary btn-sm">Save &amp; reload</button>
      </div>
    </form>`;
  panel.querySelector(".ai-test-status").textContent = testKey ? `· on (${testModel})` : "· no key";
  const keyInput = panel.querySelector("#ai-test-key");
  const modelInput = panel.querySelector("#ai-test-model");
  keyInput.value = testKey;
  modelInput.value = testModel;
  panel.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault();
    session.set(KEY_STORE, keyInput.value.trim());
    session.set(MODEL_STORE, modelInput.value.trim() || DEFAULT_MODEL);
    location.reload();
  });
  panel.querySelector("[data-clear]").addEventListener("click", () => {
    session.set(KEY_STORE, "");
    location.reload();
  });
  document.body.append(panel);
}

if (testModeAvailable) mountTestPanel();

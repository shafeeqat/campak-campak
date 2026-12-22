// "Interview with Petom": a chat where Petom (the site's makcik) asks the cook questions one at a time
// and fills in the recipe form as they go. The form stays the source of truth: every turn sends the
// form's current values, and Petom's updated draft is written back into it.
import { callAI } from "./ai.js";
import { PETOM_SCRIPT, openingMessage, scriptQuestions } from "./petom-script.js";
import { CATEGORIES, CUISINES, SPICE_LEVELS } from "./constants.js";
import { el, icon } from "./common.js";

const STORE = "campak:petom:v1";
// Only the last few messages are sent; the recipe card and the list of asked questions carry the rest.
const MAX_HISTORY = 6;

const store = {
  load() {
    try {
      return JSON.parse(localStorage.getItem(STORE) || "null");
    } catch {
      return null;
    }
  },
  save(v) {
    try {
      localStorage.setItem(STORE, JSON.stringify(v));
    } catch {}
  },
  clear() {
    try {
      localStorage.removeItem(STORE);
    } catch {}
  },
};

// Petom's lines: the first letter after a full stop (and a space or new line) is always a capital.
// "Okay, noted. acik should call you what?" → "Okay, noted. Acik should call you what?"
const capitaliseAfterFullStop = (text) => String(text).replace(/(\.\s+)(\p{Ll})/gu, (_, gap, letter) => gap + letter.toUpperCase());

// Tap-to-answer buttons for the question Petom is asking: your "choices" from the script,
// or the site's own list for category / cuisine / spice.
const LISTS = { category: CATEGORIES, cuisine: CUISINES, spice: SPICE_LEVELS };
function choicesFor(id) {
  const q = PETOM_SCRIPT.questions.find((x) => x.id === id);
  if (!q) return [];
  if (Array.isArray(q.choices) && q.choices.some((c) => c.trim())) return q.choices.filter((c) => c.trim()).slice(0, 8);
  return LISTS[q.saveTo] || [];
}

/** Petom's avatar: assets/petom.jpg if present, otherwise a "P" badge. */
export function petomAvatar(extra = "") {
  const fallback = () => el("span", { class: `petom-avatar petom-initial ${extra}`.trim(), "aria-hidden": "true" }, "P");
  const img = el("img", { class: `petom-avatar ${extra}`.trim(), src: "assets/petom.jpg", alt: "", width: "40", height: "40" });
  img.addEventListener("error", () => img.replaceWith(fallback()), { once: true });
  return img;
}

/**
 * @param {object} hooks
 *   getDraft()      → current recipe values from the form
 *   applyDraft(d)   → write Petom's draft into the form
 *   hasPhoto()      → whether a photo is attached
 *   pickPhoto()     → open the photo picker
 *   reviewDetails() → open and scroll to the form
 *   publish()       → submit the form
 *   onReset()       → called before "Start over" reloads the page
 */
export function initPetom(hooks) {
  const root = document.getElementById("petom");
  const log = document.getElementById("petom-log");
  const chips = document.getElementById("petom-chips");
  const form = document.getElementById("petom-form");
  const input = document.getElementById("petom-input");
  const sendBtn = form.querySelector('button[type="submit"]');

  root.hidden = false;
  root.querySelector(".petom-head").prepend(petomAvatar("lg"));

  const saved = store.load();
  const state = saved?.messages?.length
    ? saved
    : { messages: [{ role: "assistant", content: openingMessage() }], asking: scriptQuestions()[0]?.id || "", asked: [], ready: false, draft: null };
  state.asked ||= [];
  if (state.asking && !state.asked.includes(state.asking)) state.asked.push(state.asking);
  if (saved?.draft) hooks.applyDraft(saved.draft);

  let busy = false;
  let failed = state.messages.at(-1)?.role === "user" ? "Petom didn't get to answer that one." : false;

  // ---------- Rendering ----------
  function bubble(msg) {
    if (msg.role === "assistant") {
      return el("div", { class: "msg msg-petom" }, petomAvatar(), el("p", { class: "msg-text" }, capitaliseAfterFullStop(msg.content)));
    }
    return el("div", { class: "msg msg-cook" }, el("p", { class: "msg-text" }, msg.content));
  }

  function readyActions() {
    return el(
      "div",
      { class: "msg-actions" },
      el("button", { type: "button", class: "btn btn-outline btn-sm", onclick: hooks.reviewDetails }, icon("edit_note", "icon-sm"), "Check the details"),
      el("button", { type: "button", class: "btn btn-primary btn-sm", onclick: hooks.publish }, icon("send", "icon-sm"), "Publish recipe")
    );
  }

  function render() {
    log.replaceChildren(...state.messages.map(bubble));
    if (state.ready && !busy) log.append(readyActions());
    if (busy) log.append(el("div", { class: "msg msg-petom" }, petomAvatar(), el("p", { class: "msg-text typing", "aria-label": "Petom is typing" }, el("span"), el("span"), el("span"))));
    if (failed && !busy) {
      log.append(
        el(
          "div",
          { class: "msg-error", role: "alert" },
          el("span", {}, failed),
          el("button", { type: "button", class: "btn-link", onclick: () => ask() }, "Try again")
        )
      );
    }
    const options = busy ? [] : choicesFor(state.asking);
    chips.replaceChildren(...options.map((c) => el("button", { type: "button", class: "chip", onclick: () => send(c) }, c)));
    chips.hidden = !options.length;
    input.disabled = busy;
    sendBtn.disabled = busy;
    log.scrollTop = log.scrollHeight;
  }

  function persist() {
    store.save({ messages: state.messages.slice(-60), asking: state.asking, asked: state.asked, ready: state.ready, draft: hooks.getDraft() });
  }

  // ---------- Talking to Petom ----------
  async function ask() {
    busy = true;
    failed = false;
    render();
    try {
      const result = await callAI("/chat", {
        messages: state.messages.slice(-MAX_HISTORY),
        draft: hooks.getDraft(),
        hasPhoto: hooks.hasPhoto(),
        // Questions already dealt with aren't sent again. The one being answered now stays in,
        // so Petom knows where the answer goes.
        asked: state.asked.filter((id) => id !== state.asking),
      });
      hooks.applyDraft(result.changes || {});
      state.messages.push({ role: "assistant", content: result.reply });
      state.asking = result.asking || "";
      const ids = new Set(scriptQuestions().map((q) => q.id));
      for (const id of [state.asking, ...(result.skipped || [])]) {
        if (ids.has(id) && !state.asked.includes(id)) state.asked.push(id);
      }
      state.ready = !!result.ready;
    } catch (err) {
      failed = err.message || "Petom couldn't answer just now.";
    } finally {
      busy = false;
      render();
      persist();
      if (!failed) input.focus();
    }
  }

  function send(text) {
    text = String(text || "").trim().slice(0, 2000);
    if (!text || busy) return;
    if (failed) {
      // Drop the unanswered message before sending a new one, so the conversation stays in turn order.
      if (state.messages.at(-1)?.role === "user") state.messages.pop();
      failed = false;
    }
    state.messages.push({ role: "user", content: text });
    input.value = "";
    autoGrow();
    ask();
  }

  // ---------- Composer ----------
  function autoGrow() {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }
  input.addEventListener("input", autoGrow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(input.value);
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    send(input.value);
  });
  document.getElementById("petom-photo").addEventListener("click", hooks.pickPhoto);
  document.getElementById("petom-reset").addEventListener("click", () => {
    if (!confirm("Start a new interview? Petom will forget this conversation and the form will be cleared.")) return;
    store.clear();
    hooks.onReset();
    location.reload();
  });

  render();

  return {
    /** Tell Petom a photo was added (from the chat button or the form). */
    photoAdded() {
      if (!busy) send("I've added a photo of the dish.");
    },
    /** Save the conversation after the cook edits the form directly. */
    persist,
    /** Forget the conversation (after publishing). */
    clear: () => store.clear(),
  };
}

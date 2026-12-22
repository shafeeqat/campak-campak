// Collection page: loads every recipe once, then filters and searches on the client.
import { isConfigured, listRecipes } from "./firebase.js";
import { aiEnabled, callAI } from "./ai.js";
import {
  CATEGORIES, el, icon, formatMins, totalMins, recipeUrl, isMom, attribution,
  photoOrPlaceholder, shareButton, recipeCard, configNotice, friendlyError, pickFeatured,
} from "./common.js";

const content = document.getElementById("collection");
const chipRow = document.getElementById("filters");
const searchInput = document.getElementById("search");
const suggestBtn = document.getElementById("suggest");
const indexList = document.getElementById("recipe-index");
const dialog = document.getElementById("suggest-dialog");

const params = new URLSearchParams(location.search);
const state = {
  recipes: [],
  filter: params.get("filter") || "all",
  q: params.get("q") || "",
};
searchInput.value = state.q;

const FILTERS = {
  all: { label: "All recipes", test: () => true },
  mom: { label: "Mom's Kitchen", test: isMom },
  community: { label: "Community table", test: (r) => !isMom(r) },
};
for (const c of CATEGORIES) FILTERS[`cat:${c}`] = { label: c, test: (r) => r.category === c };

const normalize = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function matchesSearch(r, q) {
  if (!q) return true;
  const hay = normalize([r.title, r.cookName, r.category, r.description, isMom(r) ? "mom's kitchen mom" : ""].join(" "));
  return normalize(q).split(/\s+/).every((word) => hay.includes(word));
}

function visibleRecipes() {
  const f = FILTERS[state.filter] || FILTERS.all;
  return state.recipes.filter((r) => f.test(r) && matchesSearch(r, state.q.trim()));
}

function syncUrl() {
  const p = new URLSearchParams();
  if (state.filter !== "all") p.set("filter", state.filter);
  if (state.q.trim()) p.set("q", state.q.trim());
  const qs = p.toString();
  history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
}

function setFilter(key) {
  state.filter = FILTERS[key] ? key : "all";
  syncUrl();
  render();
}

// ---------- Rendering ----------

function renderChips() {
  const counts = (test) => state.recipes.filter(test).length;
  const keys = ["all", "mom", "community", ...CATEGORIES.map((c) => `cat:${c}`)].filter(
    (k) => k === "all" || k === state.filter || counts(FILTERS[k].test) > 0
  );
  chipRow.replaceChildren(
    ...keys.map((k) =>
      el(
        "button",
        { type: "button", class: "chip", "aria-pressed": String(state.filter === k), onclick: () => setFilter(k) },
        FILTERS[k].label
      )
    )
  );
}

function renderIndex() {
  const rows = [
    ["mom", "Mom's originals"],
    ["community", "Community cooks"],
    ...CATEGORIES.map((c) => [`cat:${c}`, c]),
  ]
    .map(([key, label]) => [key, label, state.recipes.filter(FILTERS[key].test).length])
    .filter(([key, , n]) => n > 0 || key === "mom" || key === "community");

  indexList.replaceChildren(
    ...rows.map(([key, label, n]) =>
      el(
        "li",
        {},
        el(
          "button",
          { type: "button", "aria-pressed": String(state.filter === key), onclick: () => setFilter(state.filter === key ? "all" : key) },
          el("span", {}, label),
          el("span", { class: "tabular" }, n)
        )
      )
    )
  );
}

function featuredCard(r) {
  const href = recipeUrl(r.id);
  const meta = [formatMins(totalMins(r)), r.spice && r.spice !== "Not spicy" ? r.spice : ""].filter(Boolean).join(" · ");
  return el(
    "article",
    { class: "card featured", id: "featured" },
    el("a", { href, class: "media", tabindex: "-1", "aria-hidden": "true" }, photoOrPlaceholder(r, "")),
    el(
      "div",
      { class: "body" },
      el(
        "div",
        { class: "meta-row" },
        isMom(r) ? attribution(r) : el("span", { class: "badge badge-community" }, icon("groups", "icon-sm"), "Community table"),
        meta && el("span", { class: "meta tabular" }, meta)
      ),
      el("h2", { class: "display-lg" }, el("a", { href }, r.title)),
      r.description && el("p", { class: "body-lg muted" }, r.description)
    ),
    el(
      "div",
      { class: "card-foot" },
      el("span", { class: "from byline script-md" }, isMom(r) ? "from Mom's handwritten notebook" : `by ${r.cookName}`),
      el(
        "div",
        { class: "actions" },
        shareButton(r),
        el("a", { href, class: "btn-link" }, "Open", icon("arrow_forward", "icon-sm"))
      )
    )
  );
}

function miniPanel(title, items) {
  if (!items.length) return null;
  return el(
    "section",
    { class: "mini-panel" },
    el("h3", { class: "headline-sm" }, title),
    el(
      "ul",
      {},
      items.map((r) =>
        el(
          "li",
          {},
          el(
            "a",
            { href: recipeUrl(r.id) },
            el("span", { class: "name" }, r.title),
            el("span", { class: "time tabular" }, formatMins(totalMins(r)))
          )
        )
      )
    )
  );
}

function emptyKitchen() {
  return el(
    "div",
    { class: "empty-state" },
    el("img", { src: "assets/logo.png", alt: "" }),
    el("h2", { class: "headline-lg" }, "The kitchen is quiet for now"),
    el("p", { class: "body-lg" }, "No recipes have been shared yet. Start the collection with a family favourite — every dish carries its cook's name."),
    el("a", { href: "add.html", class: "btn btn-primary" }, icon("add"), "Submit a recipe")
  );
}

function noMatches() {
  return el(
    "div",
    { class: "empty-state" },
    el("h2", { class: "headline-md" }, "Nothing on the table matches"),
    el("p", {}, state.q ? `No dishes or cooks match "${state.q.trim()}".` : "No recipes in this group yet."),
    el(
      "button",
      {
        type: "button",
        class: "btn btn-outline",
        onclick: () => {
          state.q = "";
          searchInput.value = "";
          setFilter("all");
        },
      },
      "Show all recipes"
    )
  );
}

function sectionHead(title, n) {
  return el(
    "div",
    { class: "section-head" },
    el("h2", { class: "headline-lg" }, title),
    el("span", { class: "count tabular" }, `${n} ${n === 1 ? "dish" : "dishes"}`)
  );
}

function render() {
  renderChips();
  renderIndex();
  suggestBtn.disabled = state.recipes.length === 0;

  if (state.recipes.length === 0) {
    content.replaceChildren(emptyKitchen());
    return;
  }

  const list = visibleRecipes();
  if (list.length === 0) {
    content.replaceChildren(noMatches());
    return;
  }

  const browsing = state.filter === "all" && !state.q.trim();

  // Filtered or searching: a simple grid of results.
  if (!browsing) {
    content.replaceChildren(
      sectionHead(FILTERS[state.filter]?.label && state.filter !== "all" ? FILTERS[state.filter].label : "Results", list.length),
      el("div", { class: "grid-feed" }, list.map(recipeCard))
    );
    return;
  }

  // Default view: featured dish beside the feed.
  const featured = pickFeatured(list);
  const rest = list.filter((r) => r !== featured);
  const quick = list.filter((r) => totalMins(r) > 0 && totalMins(r) <= 30).slice(0, 5);
  const fromMom = list.filter((r) => isMom(r) && r !== featured).slice(0, 5);
  const panels = [miniPanel("Quick to cook", quick), miniPanel("More from Mom", fromMom)].filter(Boolean);

  const featureCol = el(
    "div",
    { class: "feature-col" },
    featuredCard(featured),
    panels.length > 0 && el("div", { class: "mini-panels" }, panels)
  );

  if (rest.length === 0) {
    content.replaceChildren(el("div", {}, featureCol));
    featureCol.classList.remove("feature-col");
    return;
  }

  content.replaceChildren(
    el(
      "div",
      { class: "split" },
      featureCol,
      el("div", {}, sectionHead("From the table", rest.length), el("div", { class: "feed" }, rest.map(recipeCard)))
    )
  );
}

function renderLoading() {
  const block = (h) => el("div", { class: "skeleton", style: `height:${h}px` });
  content.replaceChildren(
    el(
      "div",
      { class: "split", "aria-busy": "true", "aria-label": "Loading recipes" },
      el("div", { class: "feature-col" }, block(520)),
      el("div", { class: "feed" }, block(320), block(320))
    )
  );
}

// ---------- Suggest me what to cook ----------
// With the AI helper configured, visitors can describe a craving; otherwise (or on "Surprise me") we pick at random.
const suggestBody = dialog.querySelector(".sheet-body");
let lastSuggestion = null;
let lastCraving = "";

const suggestionPool = () => (visibleRecipes().length ? visibleRecipes() : state.recipes);

function suggestionCard(r, reason) {
  const time = formatMins(totalMins(r));
  return el(
    "li",
    { class: "suggestion" },
    el("a", { href: recipeUrl(r.id), class: "headline-sm" }, r.title),
    el("div", { class: "suggestion-meta" }, attribution(r), time && el("span", { class: "muted tabular body-sm" }, time)),
    reason && el("p", { class: "body-sm muted" }, reason)
  );
}

function showRandom() {
  const pool = suggestionPool();
  if (!pool.length) return;
  let pick = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && pick === lastSuggestion) pick = pool[(pool.indexOf(pick) + 1) % pool.length];
  lastSuggestion = pick;
  const time = formatMins(totalMins(pick));
  suggestBody.replaceChildren(
    el("p", { class: "label-sm muted" }, "How about cooking"),
    el("h2", { class: "headline-lg" }, pick.title),
    attribution(pick),
    time && el("p", { class: "muted tabular" }, `Ready in about ${time}`),
    el(
      "div",
      { class: "sheet-actions" },
      aiEnabled && el("button", { type: "button", class: "btn btn-outline", onclick: showAsk }, "Describe a craving"),
      pool.length > 1 && el("button", { type: "button", class: "btn btn-outline", onclick: showRandom }, "Try another"),
      el("a", { href: recipeUrl(pick.id), class: "btn btn-primary" }, "Let's cook this")
    )
  );
}

function showAsk(errorMessage = "") {
  const input = el("input", {
    class: "input",
    id: "craving",
    maxlength: "300",
    placeholder: "e.g. something quick with chicken, not too spicy",
    autocomplete: "off",
  });
  input.value = lastCraving;
  const form = el(
    "form",
    {
      class: "suggest-form",
      onsubmit: (e) => {
        e.preventDefault();
        askAI(input.value.trim());
      },
    },
    el("h2", { class: "headline-md" }, "What are you in the mood for?"),
    el("label", { class: "sr-only", for: "craving" }, "Describe what you feel like eating"),
    input,
    typeof errorMessage === "string" && errorMessage && el("p", { class: "field-error", role: "alert" }, errorMessage),
    el(
      "div",
      { class: "sheet-actions" },
      el("button", { type: "button", class: "btn btn-outline", onclick: showRandom }, "Surprise me"),
      el("button", { type: "submit", class: "btn btn-primary" }, icon("auto_awesome", "icon-sm"), "Ask Petom")
    )
  );
  suggestBody.replaceChildren(form);
  if (!dialog.open) dialog.showModal();
  input.focus();
}

async function askAI(craving) {
  lastCraving = craving;
  const pool = suggestionPool().slice(0, 150);
  suggestBody.replaceChildren(
    el("p", { class: "label-sm muted" }, "Asking Petom"),
    el("p", { class: "body-lg", "aria-live": "polite" }, "Petom is flipping through the recipe box…"),
    el("div", { class: "skeleton", style: "height:120px;margin-top:8px" })
  );
  try {
    const result = await callAI("/suggest", {
      craving,
      recipes: pool.map((r) => ({
        id: r.id,
        title: r.title,
        category: r.category || undefined,
        cuisine: r.cuisine || undefined,
        spice: r.spice || undefined,
        totalMins: totalMins(r) || undefined,
        fromMom: isMom(r),
        ingredients: (r.ingredients || []).slice(0, 15).map((i) => i.slice(0, 80)),
      })),
    });
    const byId = new Map(pool.map((r) => [r.id, r]));
    const picks = (result.picks || []).filter((p) => byId.has(p.id));
    suggestBody.replaceChildren(
      el("p", { class: "label-sm muted" }, "Petom suggests"),
      result.message && el("p", { class: "body-lg" }, result.message),
      picks.length
        ? el("ol", { class: "suggestion-list" }, picks.map((p) => suggestionCard(byId.get(p.id), p.reason)))
        : el("p", { class: "muted" }, "Nothing in the recipe box quite matches yet."),
      el(
        "div",
        { class: "sheet-actions" },
        el("button", { type: "button", class: "btn btn-outline", onclick: () => showAsk() }, "Ask something else"),
        el("button", { type: "button", class: "btn btn-outline", onclick: showRandom }, "Surprise me")
      )
    );
  } catch (err) {
    showAsk(err.message);
  }
}

function suggest() {
  if (!state.recipes.length) return;
  aiEnabled ? showAsk() : showRandom();
  if (!dialog.open) dialog.showModal();
}

dialog.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});

// ---------- Events ----------
let searchTimer;
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.q = searchInput.value;
    syncUrl();
    render();
  }, 120);
});
suggestBtn.addEventListener("click", suggest);

// ---------- Boot ----------
async function boot() {
  if (!isConfigured) {
    suggestBtn.disabled = true;
    content.replaceChildren(configNotice());
    renderChips();
    renderIndex();
    return;
  }
  renderLoading();
  try {
    state.recipes = await listRecipes();
    render();
  } catch (err) {
    console.error(err);
    content.replaceChildren(
      el(
        "div",
        { class: "empty-state" },
        el("h2", { class: "headline-md" }, "We couldn't open the recipe box"),
        el("p", {}, friendlyError(err)),
        el("button", { type: "button", class: "btn btn-outline", onclick: boot }, "Try again")
      )
    );
  }
}

boot();

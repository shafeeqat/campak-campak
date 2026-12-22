// Single recipe page: recipe.html?id=<docId>  (or recipe.html?featured for the home page's featured dish)
import { isConfigured, getRecipe, listRecipes, updateRecipe, deleteRecipe, approveRecipe, onAdminChange, authReady } from "./firebase.js";
import {
  el, icon, formatMins, isMom, attribution, photoOrPlaceholder, shareRecipe,
  configNotice, friendlyError, toast, pickFeatured,
} from "./common.js";

const root = document.getElementById("recipe");
const params = new URLSearchParams(location.search);

// ---------- Ingredient quantity scaling ----------
const UNICODE_FRACTIONS = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };
const UNITS =
  "kg|g|gm|gram|grams|mg|l|litre|litres|liter|liters|ml|cup|cups|tbsp|tsp|tablespoons?|teaspoons?|oz|lb|lbs|cm|inch|inches|pcs|pieces?|cloves?|stalks?|sprigs?|slices?|cans?|packets?|bunch(?:es)?|handfuls?|pinch(?:es)?|biji|helai|batang|ulas|sudu|cawan|senduk";
// Leading amount: "1 1/2", "1/2", "1.5", "½", "1½", optionally a range "2-3", then an optional unit.
const AMOUNT_RE = new RegExp(
  String.raw`^\s*((?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?[½¼¾⅓⅔⅛]?|[½¼¾⅓⅔⅛])(?:\s*[-–]\s*(?:\d+\/\d+|\d+(?:[.,]\d+)?|[½¼¾⅓⅔⅛]))?)(\s*)(` +
    UNITS +
    String.raw`)?\b\.?`,
  "i"
);

function parseNumber(token) {
  token = token.trim().replace(",", ".");
  let total = 0;
  for (const part of token.split(/\s+/)) {
    const m = part.match(/^(\d+(?:\.\d+)?)?([½¼¾⅓⅔⅛])?$/);
    if (part.includes("/")) {
      const [a, b] = part.split("/").map(Number);
      total += b ? a / b : 0;
    } else if (m) {
      total += (m[1] ? Number(m[1]) : 0) + (m[2] ? UNICODE_FRACTIONS[m[2]] : 0);
    } else return NaN;
  }
  return total;
}

function prettyNumber(n) {
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  const nice = [[0, ""], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, ""]];
  for (const [value, glyph] of nice) {
    if (Math.abs(frac - value) < 0.04) {
      const w = value === 1 ? whole + 1 : whole;
      return glyph ? (w ? `${w}${glyph}` : glyph) : String(w);
    }
  }
  return String(Math.round(n * 10) / 10);
}

function scaleAmount(amount, factor) {
  if (factor === 1) return amount.trim();
  return amount
    .split(/\s*[-–]\s*/)
    .map((p) => {
      const n = parseNumber(p);
      return Number.isNaN(n) ? p : prettyNumber(n * factor);
    })
    .join("–");
}

function ingredientParts(line, factor) {
  const m = line.match(AMOUNT_RE);
  if (!m || !m[1]) return { amount: "", rest: line };
  const amount = scaleAmount(m[1], factor) + (m[3] ? m[2] + m[3] : "");
  return { amount, rest: (m[3] ? "" : m[2]) + line.slice(m[0].length) };
}

// ---------- Rendering ----------
function renderNotFound(message = "It may still be waiting for the family to approve it, or it may have been removed.") {
  document.title = "Recipe not found — Campak-Campak";
  root.replaceChildren(
    el(
      "div",
      { class: "empty-state", style: "margin-top:32px" },
      el("h1", { class: "headline-lg" }, "We couldn't find that recipe"),
      el("p", {}, message),
      el("a", { href: "index.html", class: "btn btn-outline" }, icon("arrow_back"), "Back to collection")
    )
  );
}

function renderRecipe(r) {
  document.title = `${r.title} — Campak-Campak`;
  const factors = [0.5, 1, 2, 3];
  const servings = Number(r.servings) || 0;
  const checkedKey = `campak:checked:${r.id}`;
  let checked = new Set();
  try {
    checked = new Set(JSON.parse(localStorage.getItem(checkedKey) || "[]"));
  } catch {}
  let factor = 1;

  const ingredientList = el("ul", { class: "ingredient-list" });
  const servingsNote = el("p", { class: "servings-note tabular" });
  const servingsValue = el("dd", { class: "tabular" });

  function drawIngredients() {
    ingredientList.replaceChildren(
      ...(r.ingredients || []).map((line, i) => {
        const { amount, rest } = ingredientParts(line, factor);
        const box = el("input", { type: "checkbox", checked: checked.has(i) });
        box.addEventListener("change", () => {
          box.checked ? checked.add(i) : checked.delete(i);
          try {
            localStorage.setItem(checkedKey, JSON.stringify([...checked]));
          } catch {}
        });
        return el("li", {}, el("label", {}, box, el("span", {}, amount && el("strong", {}, amount), rest)));
      })
    );
    const s = servings ? prettyNumber(servings * factor) : "";
    servingsValue.textContent = s ? `${s} ${servings * factor === 1 ? "serving" : "servings"}` : "—";
    servingsNote.textContent = factor === 1 ? "" : `Amounts scaled ${prettyNumber(factor)}× — double-check spices and salt to taste.`;
  }

  const scaler = el(
    "div",
    { class: "scaler", role: "group", "aria-label": "Scale ingredient amounts" },
    factors.map((f) =>
      el(
        "button",
        {
          type: "button",
          "aria-pressed": String(f === 1),
          onclick: (e) => {
            factor = f;
            scaler.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget)));
            drawIngredients();
          },
        },
        `${prettyNumber(f)}x`
      )
    )
  );

  drawIngredients();

  const meta = [r.category, r.cuisine && r.cuisine !== "Malay" ? r.cuisine : "", r.spice && r.spice !== "Not spicy" ? r.spice : ""]
    .filter(Boolean)
    .join(" · ");

  const stat = (label, valueNode) => el("div", {}, el("dt", {}, label), valueNode);

  const adminBar = el("div", { class: "admin-bar", hidden: true });
  // Only family can open a pending recipe, so this banner is only ever seen by them.
  const pendingBanner =
    r.status === "pending"
      ? el(
          "div",
          { class: "notice pending-banner", role: "status" },
          el("strong", {}, "Waiting for approval. "),
          "Only family can see this recipe until it's approved. ",
          el("a", { href: "#family-controls" }, "Approve or reject it below"),
          "."
        )
      : null;

  adminBar.id = "family-controls";
  root.replaceChildren(
    pendingBanner || "",
    el(
      "div",
      { class: "recipe-topbar" },
      el("a", { href: "index.html", class: "back-link" }, icon("arrow_back", "icon-sm"), "Back to collection"),
      el("button", { type: "button", class: "btn btn-outline btn-sm", onclick: () => shareRecipe(r) }, icon("share", "icon-sm"), "Share recipe")
    ),
    el(
      "section",
      { class: "recipe-hero" },
      el(
        "div",
        { class: "text" },
        el(
          "div",
          { class: "meta-row" },
          isMom(r) ? attribution(r) : el("span", { class: "badge badge-community" }, "Community table"),
          meta && el("span", { class: "meta" }, meta)
        ),
        el("h1", {}, r.title),
        !isMom(r) && el("p", { class: "byline" }, `by ${r.cookName}`),
        r.description && el("p", { class: "desc body-lg" }, r.description),
        el(
          "dl",
          { class: "stats" },
          stat("Prep time", el("dd", { class: "tabular" }, formatMins(r.prepMins) || "—")),
          stat("Cook time", el("dd", { class: "tabular" }, formatMins(r.cookMins) || "—")),
          stat("Servings", servingsValue)
        )
      ),
      el("div", { class: "photo" }, photoOrPlaceholder(r))
    ),
    el(
      "div",
      { class: "recipe-body" },
      el(
        "section",
        { class: "card ingredients-card", "aria-labelledby": "ing-title" },
        el("div", { class: "ingredients-head" }, el("h2", { class: "headline-md", id: "ing-title" }, "Ingredients"), scaler),
        ingredientList,
        servingsNote
      ),
      el(
        "section",
        { class: "method", "aria-labelledby": "method-title" },
        el("h2", { class: "headline-lg", id: "method-title" }, "Preparation & method"),
        el(
          "ol",
          { class: "steps" },
          (r.steps || []).map((s, i) =>
            el(
              "li",
              {},
              el("span", { class: "step-num", "aria-hidden": "true" }, i + 1),
              el("div", {}, s.title && el("h3", {}, s.title), el("p", {}, s.text))
            )
          )
        ),
        r.note &&
          el(
            "aside",
            { class: "note-box" },
            el("h2", { class: "label-sm" }, isMom(r) ? "Mom's kitchen note" : "Cook's kitchen note"),
            el("p", { class: "body-lg" }, `“${r.note}”`),
            el("p", { class: "sign byline" }, `— ${isMom(r) ? "Mom" : r.cookName}`)
          ),
        adminBar
      )
    )
  );

  // Family controls: feature on home page, delete (moderation).
  onAdminChange(({ isAdmin }) => {
    adminBar.hidden = !isAdmin;
    if (!isAdmin) return;
    const featureBtn = el(
      "button",
      {
        type: "button",
        class: "btn btn-outline btn-sm",
        onclick: async () => {
          featureBtn.disabled = true;
          try {
            await updateRecipe(r.id, { featured: !r.featured });
            r.featured = !r.featured;
            featureBtn.lastChild.textContent = r.featured ? "Remove from home page" : "Feature on home page";
            toast(r.featured ? "Featured on the home page" : "No longer featured");
          } catch (err) {
            toast(friendlyError(err), { error: true });
          } finally {
            featureBtn.disabled = false;
          }
        },
      },
      icon("star", "icon-sm"),
      el("span", {}, r.featured ? "Remove from home page" : "Feature on home page")
    );
    const deleteBtn = el(
      "button",
      {
        type: "button",
        class: "btn btn-danger btn-sm",
        onclick: async () => {
          const verb = r.status === "pending" ? "Reject and delete" : "Delete";
          if (!confirm(`${verb} "${r.title}"? This can't be undone.`)) return;
          deleteBtn.disabled = true;
          try {
            await deleteRecipe(r.id);
            location.href = r.status === "pending" ? "review.html" : "index.html";
          } catch (err) {
            toast(friendlyError(err), { error: true });
            deleteBtn.disabled = false;
          }
        },
      },
      icon("delete", "icon-sm"),
      r.status === "pending" ? "Reject" : "Delete recipe"
    );
    const approveBtn =
      r.status === "pending" &&
      el(
        "button",
        {
          type: "button",
          class: "btn btn-primary btn-sm",
          onclick: async () => {
            approveBtn.disabled = true;
            try {
              await approveRecipe(r.id);
              r.status = "approved";
              toast("Approved — it's live on the site now");
              approveBtn.remove();
              pendingBanner.remove();
            } catch (err) {
              toast(friendlyError(err), { error: true });
              approveBtn.disabled = false;
            }
          },
        },
        icon("check", "icon-sm"),
        "Approve"
      );
    adminBar.replaceChildren(el("span", { class: "label-sm" }, "Family controls"), approveBtn, featureBtn, deleteBtn);
  });
}

async function boot() {
  if (!isConfigured) {
    root.replaceChildren(el("div", { style: "margin-top:32px" }, configNotice()));
    return;
  }
  root.replaceChildren(el("div", { class: "skeleton", style: "height:420px;margin-top:32px", "aria-busy": "true" }));
  try {
    if (params.has("featured")) {
      const featured = pickFeatured(await listRecipes());
      if (!featured) return renderNotFound("No recipes have been shared yet — be the first!");
      history.replaceState(null, "", `?id=${encodeURIComponent(featured.id)}`);
      return renderRecipe(featured);
    }
    const id = params.get("id");
    if (!id) return renderNotFound("The link looks incomplete.");
    await authReady; // family can open recipes that are still waiting for approval
    const recipe = await getRecipe(id);
    recipe ? renderRecipe(recipe) : renderNotFound();
  } catch (err) {
    if (err?.code === "permission-denied") return renderNotFound();
    console.error(err);
    renderNotFound(friendlyError(err));
  }
}

boot();

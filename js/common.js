// Shared helpers: element builder, formatting, toasts, sharing, header/footer behaviour, recipe cards.
import { isConfigured, sdkFailed, onAdminChange, signInFamily, signOutFamily } from "./firebase.js";

export { CATEGORIES, CUISINES, SPICE_LEVELS } from "./constants.js";

/**
 * Tiny element builder. User content is always set as text, never as HTML.
 * el("a", { href: "/", class: "x", onclick: fn }, "text", childNode)
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export const icon = (name, extra = "") => el("span", { class: `icon ${extra}`.trim(), "aria-hidden": "true" }, name);

export function formatMins(total) {
  const mins = Number(total) || 0;
  if (mins <= 0) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const parts = [];
  if (h) parts.push(`${h} ${h === 1 ? "hr" : "hrs"}`);
  if (m) parts.push(`${m} ${m === 1 ? "min" : "mins"}`);
  return parts.join(" ");
}

export const totalMins = (r) => (Number(r.prepMins) || 0) + (Number(r.cookMins) || 0);

export const recipeUrl = (id) => `recipe.html?id=${encodeURIComponent(id)}`;

export const isMom = (r) => r.source === "mom";

/** The dish shown on the home page: one marked featured, else Mom's newest, else the newest overall. */
export const pickFeatured = (list) => list.find((r) => r.featured) || list.find(isMom) || list[0] || null;

/** "by Aisyah Rahman" in script, or the Mom's Kitchen badge. */
export function attribution(r, size = "script-md") {
  if (isMom(r)) return el("span", { class: "badge" }, icon("skillet", "icon-sm"), "Mom's Kitchen");
  return el("p", { class: `byline ${size}` }, `by ${r.cookName || "a friend"}`);
}

export function photoOrPlaceholder(r, alt) {
  if (r.photo) return el("img", { src: r.photo, alt: alt ?? r.title, loading: "lazy", decoding: "async" });
  return el("div", { class: "photo-placeholder", role: "img", "aria-label": "No photo yet" }, icon("restaurant"));
}

// ---------- Toasts ----------
let toastRegion;
export function toast(message, { error = false } = {}) {
  if (!toastRegion) {
    toastRegion = el("div", { class: "toast-region", role: "status", "aria-live": "polite" });
    document.body.append(toastRegion);
  }
  const t = el("div", { class: `toast${error ? " error" : ""}` }, message);
  toastRegion.append(t);
  setTimeout(() => {
    t.classList.add("leaving");
    t.addEventListener("animationend", () => t.remove(), { once: true });
    setTimeout(() => t.remove(), 400);
  }, 2600);
}

// ---------- Sharing ----------
export async function shareRecipe(r) {
  const url = new URL(recipeUrl(r.id), location.href).href;
  const title = isMom(r) ? `${r.title} — from Mom's Kitchen` : `${r.title} by ${r.cookName}`;
  if (navigator.share) {
    try {
      await navigator.share({ title, text: `${title} on Campak-Campak`, url });
      return;
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied — paste it anywhere to share");
  } catch {
    window.prompt("Copy this link to share the recipe:", url);
  }
}

export function shareButton(r) {
  return el(
    "button",
    { type: "button", class: "btn btn-outline btn-sm", onclick: () => shareRecipe(r) },
    icon("share", "icon-sm"),
    "Share recipe"
  );
}

// ---------- Recipe card (feed) ----------
export function recipeCard(r) {
  const href = recipeUrl(r.id);
  const time = formatMins(totalMins(r));
  return el(
    "article",
    { class: "card recipe-card" },
    el("a", { href, class: "media", tabindex: "-1", "aria-hidden": "true" }, photoOrPlaceholder(r, "")),
    el(
      "div",
      { class: "body" },
      el(
        "div",
        { class: "title-row" },
        el("h3", { class: "title" }, el("a", { href }, r.title)),
        time && el("span", { class: "time tabular" }, time)
      ),
      attribution(r),
      r.description && el("p", { class: "desc" }, r.description)
    ),
    el(
      "div",
      { class: "card-foot" },
      el("a", { href, class: "btn-link" }, "View recipe"),
      shareButton(r)
    )
  );
}

// ---------- Setup notice ----------
export function configNotice() {
  if (sdkFailed) {
    return el(
      "div",
      { class: "notice" },
      el("h2", { class: "headline-sm" }, "We couldn't reach the recipe box"),
      el("p", { class: "muted", style: "margin-top:6px" }, "Firebase didn't load. Check your internet connection (or an ad blocker) and refresh the page.")
    );
  }
  return el(
    "div",
    { class: "notice" },
    el("h2", { class: "headline-sm" }, "Almost ready to cook"),
    el(
      "p",
      { class: "muted", style: "margin-top:6px" },
      "Connect Firebase to start saving recipes: paste your web app config into ",
      el("code", {}, "js/firebase-config.js"),
      ". The README has step-by-step instructions."
    )
  );
}

export function friendlyError(err) {
  const code = err?.code || "";
  if (code.includes("permission-denied")) return "The kitchen door is locked — check your Firestore rules.";
  if (code.includes("unavailable") || !navigator.onLine) return "You seem to be offline. Check your connection and try again.";
  return err?.message || "Something went wrong. Please try again.";
}

// ---------- Header & footer ----------
function initHeader() {
  const toggle = document.querySelector(".menu-toggle");
  const menu = document.getElementById("mobile-menu");
  if (toggle && menu) {
    toggle.addEventListener("click", () => {
      const open = menu.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
      toggle.querySelector(".icon").textContent = open ? "close" : "menu";
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && menu.classList.contains("open")) toggle.click();
    });
  }
}

function initFooterAuth() {
  const btn = document.getElementById("family-auth");
  if (!btn || !isConfigured) return;
  btn.hidden = false;
  let signedIn = false;
  const reviewLink = el("a", { href: "review.html", class: "footer-auth", hidden: true }, "Review recipes");
  btn.before(reviewLink);
  onAdminChange(({ user, isAdmin }) => {
    signedIn = !!user;
    btn.textContent = user ? `Sign out${isAdmin ? " (family)" : ""}` : "Family sign in";
    reviewLink.hidden = !isAdmin;
  });
  btn.addEventListener("click", async () => {
    try {
      if (signedIn) {
        await signOutFamily();
        toast("Signed out");
      } else {
        await signInFamily();
      }
    } catch (err) {
      if (err?.code !== "auth/popup-closed-by-user") toast(friendlyError(err), { error: true });
    }
  });
}

initHeader();
initFooterAuth();

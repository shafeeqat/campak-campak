// Review recipes (family admins): approve or reject recipes visitors have shared.
import { isConfigured, authReady, onAdminChange, listPendingRecipes, approveRecipe, deleteRecipe, signInFamily } from "./firebase.js";
import { el, icon, formatMins, totalMins, recipeUrl, photoOrPlaceholder, configNotice, friendlyError, toast } from "./common.js";

const root = document.getElementById("review");

const dateFmt = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function message(title, text, action) {
  root.replaceChildren(el("div", { class: "empty-state" }, el("h2", { class: "headline-md" }, title), el("p", {}, text), action));
}

function pendingCard(r) {
  const meta = [r.category, r.cuisine, r.spice, formatMins(totalMins(r)), r.servings ? `${r.servings} servings` : ""].filter(Boolean).join(" · ");
  const card = el(
    "article",
    { class: "card review-card" },
    el("div", { class: "review-photo" }, photoOrPlaceholder(r)),
    el(
      "div",
      { class: "review-body" },
      el("p", { class: "label-sm muted" }, r.createdAt ? `Sent ${dateFmt.format(r.createdAt)}` : "Just sent"),
      el("h2", { class: "headline-md" }, r.title),
      el("p", { class: "byline script-md" }, `by ${r.cookName}`),
      meta && el("p", { class: "body-sm muted" }, meta),
      r.description && el("p", {}, r.description),
      el(
        "details",
        { class: "review-details" },
        el("summary", {}, `Ingredients (${r.ingredients?.length || 0}) and steps (${r.steps?.length || 0})`),
        el("h3", { class: "label-sm" }, "Ingredients"),
        el("ul", {}, (r.ingredients || []).map((i) => el("li", {}, i))),
        el("h3", { class: "label-sm" }, "Steps"),
        el("ol", {}, (r.steps || []).map((st) => el("li", {}, st.title && el("strong", {}, `${st.title}. `), st.text))),
        r.note && el("h3", { class: "label-sm" }, "Kitchen note"),
        r.note && el("p", { style: "white-space:pre-line" }, r.note)
      ),
      el(
        "div",
        { class: "review-actions" },
        el("a", { href: recipeUrl(r.id), class: "btn btn-outline btn-sm" }, icon("open_in_new", "icon-sm"), "Open full page"),
        el("button", { type: "button", class: "btn btn-danger btn-sm", onclick: () => reject(r, card) }, icon("close", "icon-sm"), "Reject"),
        el("button", { type: "button", class: "btn btn-primary btn-sm", onclick: () => approve(r, card) }, icon("check", "icon-sm"), "Approve")
      )
    )
  );
  return card;
}

function setBusy(card, busy) {
  card.querySelectorAll("button").forEach((b) => (b.disabled = busy));
}

function removeCard(card) {
  card.remove();
  updateCount();
}

async function approve(r, card) {
  setBusy(card, true);
  try {
    await approveRecipe(r.id);
    toast(`${r.title} is live now`);
    removeCard(card);
  } catch (err) {
    toast(friendlyError(err), { error: true });
    setBusy(card, false);
  }
}

async function reject(r, card) {
  if (!confirm(`Reject "${r.title}" by ${r.cookName}? It will be deleted and can't be undone.`)) return;
  setBusy(card, true);
  try {
    await deleteRecipe(r.id);
    toast(`${r.title} rejected`);
    removeCard(card);
  } catch (err) {
    toast(friendlyError(err), { error: true });
    setBusy(card, false);
  }
}

function updateCount() {
  const n = root.querySelectorAll(".review-card").length;
  const head = root.querySelector(".section-head .count");
  if (head) head.textContent = `${n} waiting`;
  if (n === 0) message("All caught up", "No recipes are waiting for approval.", el("a", { href: "index.html", class: "btn btn-outline" }, "Back to collection"));
}

async function load() {
  root.replaceChildren(el("div", { class: "skeleton", style: "height:240px", "aria-busy": "true" }));
  try {
    const pending = await listPendingRecipes();
    if (!pending.length) return updateCount();
    root.replaceChildren(
      el("div", { class: "section-head" }, el("h2", { class: "headline-lg" }, "Waiting for approval"), el("span", { class: "count tabular" }, "")),
      el("div", { class: "review-list" }, pending.map(pendingCard))
    );
    updateCount();
  } catch (err) {
    console.error(err);
    message("Couldn't load the waiting recipes", friendlyError(err), el("button", { type: "button", class: "btn btn-outline", onclick: load }, "Try again"));
  }
}

async function boot() {
  if (!isConfigured) return root.replaceChildren(configNotice());
  await authReady;
  onAdminChange(({ user, isAdmin }) => {
    if (isAdmin) return load();
    if (user) return message("Family only", "This page is for family admins. You're signed in, but not as family.", null);
    message(
      "Family only",
      "Sign in with your family Google account to review recipes.",
      el(
        "button",
        {
          type: "button",
          class: "btn btn-primary",
          onclick: async () => {
            try {
              await signInFamily();
            } catch (err) {
              if (err?.code !== "auth/popup-closed-by-user") toast(friendlyError(err), { error: true });
            }
          },
        },
        "Family sign in"
      )
    );
  });
}

boot();

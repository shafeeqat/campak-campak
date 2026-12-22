// Submit a recipe: Petom interview (when the AI helper is on), form, live preview card, photo compression, publish.
import { isConfigured, createRecipe, onAdminChange } from "./firebase.js";
import { aiEnabled } from "./ai.js";
import { initPetom } from "./petom.js";
import { missingScriptLines } from "./petom-script.js";
import {
  CATEGORIES, CUISINES, SPICE_LEVELS, el, icon, recipeCard, configNotice, friendlyError, toast, recipeUrl,
} from "./common.js";

const form = document.getElementById("recipe-form");
const F = form.elements; // named fields (form.title would be the form's own title attribute)
const previewSlot = document.getElementById("preview");
const statusEl = document.getElementById("form-status");
const publishBtn = document.getElementById("publish");
const ingredientList = document.getElementById("ingredients");
const stepList = document.getElementById("steps");
const dropzone = document.getElementById("dropzone");
const photoInput = document.getElementById("photo");
const photoChosen = document.getElementById("photo-chosen");
const adminOptions = document.getElementById("admin-options");

const LIMITS = { title: 120, cookName: 60, description: 300, ingredient: 200, stepTitle: 80, stepText: 2000, note: 1000 };
const MAX_PHOTO_CHARS = 700_000; // keep each recipe well under Firestore's 1 MiB document limit

let photoDataUrl = null;
let isAdmin = false;
let dirty = false;

// ---------- Selects ----------
function fillSelect(select, options, placeholder) {
  if (placeholder) select.append(el("option", { value: "" }, placeholder));
  for (const o of options) select.append(el("option", { value: o }, o));
}
fillSelect(F.category, CATEGORIES, "Choose a category");
fillSelect(F.cuisine, CUISINES);
fillSelect(F.spice, SPICE_LEVELS, "Choose spice level");
// With Petom, start blank so she asks; without, keep sensible defaults.
if (aiEnabled && missingScriptLines().length === 0) F.servings.value = "";
else F.spice.value = "Medium spice";

// ---------- Repeating rows ----------
function removeButton(label, onRemove) {
  return el("button", { type: "button", class: "row-remove", "aria-label": label, onclick: onRemove }, icon("close"));
}

function addIngredientRow(value = "", focus = false) {
  const input = el("input", {
    class: "input",
    name: "ingredient",
    maxlength: LIMITS.ingredient,
    placeholder: ingredientList.children.length === 0 ? "e.g. 500g beef, cut into chunks" : "e.g. 2 stalks lemongrass, bruised",
    "aria-label": `Ingredient ${ingredientList.children.length + 1}`,
  });
  input.value = value;
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const rows = [...ingredientList.querySelectorAll("input")];
      if (rows.at(-1) === input && input.value.trim()) addIngredientRow("", true);
      else rows[rows.indexOf(input) + 1]?.focus();
    }
  });
  const row = el(
    "div",
    { class: "row-item" },
    input,
    removeButton("Remove ingredient", () => {
      if (ingredientList.children.length > 1) row.remove();
      else input.value = "";
      relabel();
      updatePreview();
    })
  );
  ingredientList.append(row);
  if (focus) input.focus();
}

function addStepRow(focus = false, title = "", body = "") {
  const n = stepList.children.length + 1;
  const titleInput = el("input", {
    class: "input",
    name: "stepTitle",
    maxlength: LIMITS.stepTitle,
    placeholder: "Short title (optional), e.g. Blend the rempah",
  });
  const text = el("textarea", {
    class: "textarea",
    name: "stepText",
    maxlength: LIMITS.stepText,
    placeholder: "Describe this step — heat levels, timings, and how it should look when it's ready.",
  });
  titleInput.value = title;
  text.value = body;
  const row = el(
    "div",
    { class: "step-item" },
    el("span", { class: "step-num", "aria-hidden": "true" }, n),
    el("div", { class: "step-fields" }, titleInput, text),
    removeButton("Remove step", () => {
      if (stepList.children.length > 1) row.remove();
      else {
        titleInput.value = "";
        text.value = "";
      }
      relabel();
    })
  );
  stepList.append(row);
  relabel();
  if (focus) titleInput.focus();
}

function relabel() {
  [...stepList.children].forEach((row, i) => {
    row.querySelector(".step-num").textContent = i + 1;
    row.querySelector("input").setAttribute("aria-label", `Step ${i + 1} title (optional)`);
    row.querySelector("textarea").setAttribute("aria-label", `Step ${i + 1} instructions`);
  });
  [...ingredientList.querySelectorAll("input")].forEach((inp, i) => inp.setAttribute("aria-label", `Ingredient ${i + 1}`));
}

addIngredientRow();
addIngredientRow();
addStepRow();
document.getElementById("add-ingredient").addEventListener("click", () => addIngredientRow("", true));
document.getElementById("add-step").addEventListener("click", () => addStepRow(true));

// ---------- Photo ----------
async function loadImage(file) {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {}
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That file doesn't look like a photo we can read."));
    img.src = URL.createObjectURL(file);
  });
}

async function compressPhoto(file) {
  const img = await loadImage(file);
  const w0 = img.width, h0 = img.height;
  for (const maxSide of [1400, 1100, 800]) {
    const scale = Math.min(1, maxSide / Math.max(w0, h0));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w0 * scale);
    canvas.height = Math.round(h0 * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.72, 0.6]) {
      let url = canvas.toDataURL("image/webp", quality);
      if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", quality);
      if (url.length <= MAX_PHOTO_CHARS) return url;
    }
  }
  throw new Error("That photo is too large even after shrinking. Try a smaller one.");
}

async function handlePhoto(file) {
  if (!file) return;
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) {
    toast("Please choose a JPG, PNG or WebP photo", { error: true });
    return;
  }
  photoChosen.replaceChildren(el("span", { class: "muted" }, "Preparing your photo…"));
  photoChosen.hidden = false;
  try {
    photoDataUrl = await compressPhoto(file);
    dirty = true;
    photoChosen.replaceChildren(
      el("img", { src: photoDataUrl, alt: "Your dish photo" }),
      el(
        "div",
        {},
        el("p", { class: "body-sm" }, file.name),
        el(
          "button",
          {
            type: "button",
            class: "btn-link",
            onclick: () => {
              photoDataUrl = null;
              photoInput.value = "";
              photoChosen.hidden = true;
              updatePreview();
            },
          },
          "Remove photo"
        )
      )
    );
    updatePreview();
    petom?.photoAdded();
  } catch (err) {
    photoDataUrl = null;
    photoChosen.hidden = true;
    toast(err.message, { error: true });
  }
}

photoInput.addEventListener("change", () => handlePhoto(photoInput.files[0]));
["dragenter", "dragover"].forEach((t) =>
  dropzone.addEventListener(t, (e) => {
    e.preventDefault();
    dropzone.classList.add("dragging");
  })
);
["dragleave", "drop"].forEach((t) => dropzone.addEventListener(t, () => dropzone.classList.remove("dragging")));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  handlePhoto(e.dataTransfer.files[0]);
});

// ---------- Collect & validate ----------
const intOrZero = (v) => Math.max(0, Math.min(10000, parseInt(v, 10) || 0));

function collect() {
  const asMom = isAdmin && F.asMom.checked;
  return {
    title: F.title.value.trim(),
    cookName: asMom ? "Mom" : F.cookName.value.trim(),
    source: asMom ? "mom" : "community",
    featured: isAdmin && F.featured.checked,
    category: F.category.value,
    cuisine: F.cuisine.value,
    spice: F.spice.value,
    description: F.description.value.trim(),
    servings: intOrZero(F.servings.value),
    prepMins: intOrZero(F.prepMins.value),
    cookMins: intOrZero(F.cookMins.value),
    ingredients: [...ingredientList.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean),
    steps: [...stepList.children]
      .map((row) => ({ title: row.querySelector("input").value.trim(), text: row.querySelector("textarea").value.trim() }))
      .filter((s) => s.text),
    note: F.note.value.trim(),
    photo: photoDataUrl,
  };
}

function setError(field, message) {
  const holder = field.closest(".field");
  holder.querySelector(".field-error")?.remove();
  field.removeAttribute("aria-invalid");
  if (message) {
    field.setAttribute("aria-invalid", "true");
    holder.append(el("p", { class: "field-error" }, message));
  }
}

function validate(data) {
  const errors = [];
  const check = (field, message) => {
    setError(field, message);
    if (message) errors.push(field);
  };
  check(F.title, data.title ? "" : "Give your dish a name");
  check(F.cookName, data.source === "mom" || data.cookName ? "" : "Add your name so we can credit you");
  check(F.category, data.category ? "" : "Pick a category");
  const firstIngredient = ingredientList.querySelector("input");
  check(firstIngredient, data.ingredients.length ? "" : "Add at least one ingredient");
  const firstStep = stepList.querySelector("textarea");
  check(firstStep, data.steps.length ? "" : "Describe at least one step");
  return errors;
}

// ---------- Live preview ----------
function updatePreview() {
  const data = collect();
  const card = recipeCard({
    id: "preview",
    ...data,
    title: data.title || "Your dish name",
    cookName: data.cookName || "your name",
    description: data.description || "Your recipe will appear on the community table with this attribution.",
  });
  card.querySelectorAll("a, button").forEach((n) => {
    n.setAttribute("tabindex", "-1");
    n.addEventListener("click", (e) => e.preventDefault());
  });
  card.setAttribute("aria-hidden", "true");
  card.inert = true;
  previewSlot.replaceChildren(card);
}

form.addEventListener("input", (e) => {
  dirty = true;
  if (e.target.getAttribute("aria-invalid")) setError(e.target, "");
  updatePreview();
});

// ---------- Family options ----------
onAdminChange(({ isAdmin: admin }) => {
  isAdmin = admin;
  adminOptions.hidden = !admin;
  if (!admin) {
    F.asMom.checked = false;
    F.featured.checked = false;
  }
  syncMomToggle();
});

function syncMomToggle() {
  const asMom = isAdmin && F.asMom.checked;
  F.cookName.disabled = asMom;
  F.cookName.closest(".field").style.opacity = asMom ? "0.5" : "";
  updatePreview();
}
F.asMom.addEventListener("change", syncMomToggle);

// ---------- Petom (AI interview) ----------
const detailsPanel = document.getElementById("details-panel");
let petom = null;

/** The form's current values, in the shape Petom works with. */
function getDraft() {
  const d = collect();
  const orNull = (v) => (v === "" || v === 0 ? null : v);
  return {
    title: orNull(d.title),
    cookName: d.source === "mom" ? "Mom" : orNull(d.cookName),
    category: orNull(d.category),
    cuisine: orNull(d.cuisine),
    spice: orNull(d.spice),
    description: orNull(d.description),
    servings: orNull(d.servings),
    prepMins: orNull(d.prepMins),
    cookMins: orNull(d.cookMins),
    ingredients: d.ingredients,
    steps: d.steps,
    note: orNull(d.note),
  };
}

const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Write Petom's draft into the form. Unknown (null/empty) values never erase what's already there. */
function applyDraft(d) {
  const setText = (field, v) => {
    if (typeof v === "string" && v.trim() && field.value !== v) field.value = v;
  };
  const setNum = (field, v) => {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) field.value = String(Math.round(v));
  };
  const setSelect = (field, v) => {
    if (v && [...field.options].some((o) => o.value === v)) field.value = v;
  };
  setText(F.title, d.title);
  if (!(isAdmin && F.asMom.checked)) setText(F.cookName, d.cookName);
  setSelect(F.category, d.category);
  setSelect(F.cuisine, d.cuisine);
  setSelect(F.spice, d.spice);
  setText(F.description, d.description);
  setNum(F.servings, d.servings);
  setNum(F.prepMins, d.prepMins);
  setNum(F.cookMins, d.cookMins);
  setText(F.note, d.note);

  const current = collect();
  if (Array.isArray(d.ingredients) && d.ingredients.length && !sameList(d.ingredients, current.ingredients)) {
    ingredientList.replaceChildren();
    d.ingredients.forEach((line) => addIngredientRow(line));
  }
  const steps = Array.isArray(d.steps) ? d.steps.filter((st) => st && st.text) : [];
  if (steps.length && !sameList(steps, current.steps)) {
    stepList.replaceChildren();
    steps.forEach((st) => addStepRow(false, st.title || "", st.text));
  }
  relabel();
  form.querySelectorAll('[aria-invalid="true"]').forEach((f) => setError(f, ""));
  dirty = true;
  updatePreview();
}

function reviewDetails() {
  detailsPanel.open = true;
  detailsPanel.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

const missingLines = missingScriptLines();
const petomOn = aiEnabled && missingLines.length === 0;

if (aiEnabled && !petomOn && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
  // Only you see this, while testing: Petom waits for her lines.
  document.getElementById("setup-slot").append(
    el(
      "div",
      { class: "notice", style: "margin-top:16px" },
      el("h2", { class: "headline-sm" }, "Petom is waiting for her lines"),
      el("p", { class: "muted", style: "margin-top:6px" }, "Write these in ", el("code", {}, "js/petom-script.js"), ", then refresh. Until then, this page shows the normal form:"),
      el("ul", { class: "muted", style: "margin:6px 0 0;padding-left:20px" }, missingLines.map((m) => el("li", {}, m)))
    )
  );
}

if (petomOn) {
  petom = initPetom({
    getDraft,
    applyDraft,
    hasPhoto: () => !!photoDataUrl,
    pickPhoto: () => photoInput.click(),
    reviewDetails,
    publish: () => form.requestSubmit(),
    onReset: () => {
      dirty = false;
    },
  });
  // Keep the saved conversation in step when the cook edits the form by hand.
  let saveTimer;
  form.addEventListener("input", () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => petom.persist(), 400);
  });
} else {
  // No AI helper: plain form, open, no expander.
  document.getElementById("page-title").textContent = "Submit a recipe";
  document.getElementById("page-intro").replaceChildren(
    "Add your family favourite to the community table. Every recipe shows the dish name and ",
    el("span", { class: "byline" }, "by your name.")
  );
  document.title = "Submit a recipe — Campak-Campak";
  detailsPanel.open = true;
  detailsPanel.classList.add("plain");
}

// ---------- Submit ----------
window.addEventListener("beforeunload", (e) => {
  if (dirty) e.preventDefault();
});

document.getElementById("cancel").addEventListener("click", () => {
  if (!dirty || confirm("Leave without publishing? Your recipe won't be saved.")) {
    dirty = false;
    location.href = "index.html";
  }
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  statusEl.textContent = "";
  if (F.website.value) return; // honeypot: bots fill hidden fields

  const data = collect();
  const errors = validate(data);
  if (errors.length) {
    statusEl.textContent = "A few things need your attention.";
    detailsPanel.open = true;
    errors[0].focus();
    return;
  }

  if (!isConfigured) {
    statusEl.textContent = "Firebase isn't connected yet — see the README.";
    detailsPanel.open = true;
    return;
  }

  // Family recipes go live straight away; everyone else's waits for a family admin to approve it.
  data.status = isAdmin ? "approved" : "pending";

  publishBtn.disabled = true;
  publishBtn.textContent = isAdmin ? "Publishing…" : "Sending…";
  try {
    const id = await createRecipe(data);
    dirty = false;
    petom?.clear();
    if (isAdmin) {
      toast("Recipe published — terima kasih!");
      location.href = recipeUrl(id);
    } else {
      showThankYou(data);
    }
  } catch (err) {
    console.error(err);
    statusEl.textContent = friendlyError(err);
    detailsPanel.open = true;
    publishBtn.disabled = false;
    publishBtn.textContent = "Publish recipe";
  }
});

/** After a visitor submits: their recipe is waiting for the family to approve it. */
function showThankYou(data) {
  const main = document.getElementById("main");
  main.replaceChildren(
    el(
      "div",
      { class: "empty-state thank-you", style: "margin-top:32px" },
      el("img", { src: "assets/petom.jpg", alt: "", class: "thank-you-avatar" }),
      el("h1", { class: "headline-lg" }, "Terima kasih!"),
      el("p", { class: "body-lg" }, `Your ${data.title} is with the family now. They'll check it and put it up on the site soon.`),
      el(
        "div",
        { class: "sheet-actions", style: "justify-content:center" },
        el("a", { href: "index.html", class: "btn btn-outline" }, "Back to collection"),
        el("a", { href: "add.html", class: "btn btn-primary" }, "Submit another recipe")
      )
    )
  );
  main.scrollIntoView();
  document.title = "Thank you — Campak-Campak";
}

if (!isConfigured) {
  document.getElementById("setup-slot").prepend(configNotice());
}

updatePreview();

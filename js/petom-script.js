// ============================================================================================
//  PETOM'S SCRIPT — everything Petom says during "Interview with Petom", in your own words.
// ============================================================================================
//
//  How it works
//  • Petom asks the questions below IN THIS ORDER, one at a time, copying your words exactly.
//  • She skips a question when the cook already answered it earlier, or when you leave "ask" empty.
//  • The AI only reads the cook's answers and fills in the recipe card. It does not write its own lines,
//    except a very short one (in your style) when nothing in this script fits.
//
//  What to fill in
//  • ask       What Petom says. Leave "" to skip the question.
//  • choices   Optional tap-to-answer buttons, e.g. ["Not spicy", "Sikit je", "Pedas gila"].
//              For category, cuisine and spice, the site's own lists are shown if you leave this empty.
//  • You can use {name} (the cook's name), {dish} (the dish) and, in follow-ups, {ingredient}.
//
//  Must-haves before Petom switches on (otherwise the page shows the normal form):
//    greeting, and the "ask" for: dish, cook_name, ingredients, steps.
//
//  "saveTo" tells Petom where the answer goes on the recipe card. Don't change it unless you
//  want an answer stored somewhere else (title, cookName, category, cuisine, spice, servings,
//  prepMins, cookMins, ingredients, steps, description, note, photo, or none).
//
//  After editing: refresh the page to test locally. For the live site, also redeploy the
//  Worker (cd worker && npm run deploy), because it reads this file too.
// ============================================================================================

export const PETOM_SCRIPT = {
  // First thing Petom says when the chat opens (the first question is added after it automatically).
  greeting: "Assalamualaikum! acik Petom here. Aku dah penat dah membebel. Sekarang ni kita record recipe kau. One important thing to note, acik will ask so many things. You just make sure answer my questions. Nanti acik organise everything nicely.",

  questions: [
    // ---------- The dish ----------
    {
      id: "dish",
      about: "Which dish they're sharing.",
      saveTo: "title",
      ask: "So, what recipe you want to share today?",
    },
    {
      id: "other_names",
      about: "Any other name for it, or what the family calls it at home.",
      saveTo: "description",
      ask: "Got any other name for this dish? Or what your family calls it at home? Kalau takde, takpe.",
    },
    {
      id: "category",
      about: "What kind of dish it is (main, kuih, sambal…).",
      saveTo: "category",
      ask: "This one is lauk, kuih, or what?",
      choices: [],
    },
    {
      id: "cuisine",
      about: "Malay, Peranakan, Indian Muslim…",
      saveTo: "cuisine",
      ask: "This one Malay style, Peranakan, or ..?",
      choices: [],
    },

    // ---------- The cook ----------
    {
      id: "cook_name",
      about: "Their name, shown as 'by …' on the recipe.",
      saveTo: "cookName",
      ask: "Nama kau apa, nak?",
    },

    // ---------- The story ----------
    {
      id: "learned_from",
      about: "Who taught them, or whose recipe it originally is.",
      saveTo: "description",
      ask: "Ok siapa yang ajar you to make {dish}?",
    },
    {
      id: "occasion",
      about: "When they usually cook it (Raya, kenduri, weekends, rainy days…).",
      saveTo: "description",
      ask: "Usually you cook this when? Raya, kenduri, or anytime also can?",
    },
    {
      id: "memory",
      about: "A memory or story attached to the dish.",
      saveTo: "description",
      ask: "Got any story behind this dish? acik memang kaypoh.",
    },

    // ---------- Ingredients ----------
    {
      id: "ingredients",
      about: "All the ingredients with amounts. They can list everything at once.",
      saveTo: "ingredients",
      ask: "Okay, now the bahan2. Type je kat sini apa and berapa nak taruk. Tulis betul2 kang nanti aku naik angin baru kau tahu.",
    },
    {
      id: "rempah",
      about: "What goes into the blended paste / rempah, if there is one.",
      saveTo: "ingredients",
      ask: "Ada bahan yang kena blend tak? Apa yang kau blend?",
    },
    {
      id: "garnish",
      about: "Anything for garnish or to sprinkle on top.",
      saveTo: "ingredients",
      ask: "Anything to tabur on top before serving? Bawang goreng ke apa ke..",
    },
    {
      id: "substitutes",
      about: "Hard-to-find ingredients and what to use instead.",
      saveTo: "note",
      ask: "Ada tak bahan yang susah? Kalau ada boleh ganti dengan apa? Macam kalau asam tu aku guna Lemon je. Kau jgn ketawa pulak.",
    },

    // ---------- Method ----------
    {
      id: "prep_ahead",
      about: "Anything to do before cooking (soak, marinate overnight, toast kerisik…).",
      saveTo: "steps",
      ask: "Anything to prepare the day before? Nak perap/marinate ke ..?",
    },
    {
      id: "steps",
      about: "How they cook it, from start to finish, in their own words.",
      saveTo: "steps",
      ask: "Ok now tell acik how you cook it, from start until finish. Take your time.",
    },
    {
      id: "heat",
      about: "Fire level: big fire, small fire, when to lower it.",
      saveTo: "steps",
      ask: "Big fire or small fire? When to slow down the fire?",
    },
    {
      id: "doneness",
      about: "How you know it's ready (colour, oil separating, texture, smell).",
      saveTo: "steps",
      ask: "How do you know it's ready? What should it look like?",
    },
    {
      id: "mistakes",
      about: "Common mistakes people make with this dish.",
      saveTo: "note",
      ask: "What mistake people always make with this one?",
    },

    // ---------- Time & serving ----------
    {
      id: "prep_time",
      about: "How long the preparation takes.",
      saveTo: "prepMins",
      ask: "Ok how long it takes to prep before you cook this meal?",
    },
    {
      id: "cook_time",
      about: "How long the cooking takes.",
      saveTo: "cookMins",
      ask: "And the cooking itself, how long?",
    },
    {
      id: "servings",
      about: "How many people it feeds.",
      saveTo: "servings",
      ask: "This amount can feed how many people?",
      choices: ["2", "4", "6", "8", "10 or more"],
    },
    {
      id: "spice",
      about: "How spicy it is.",
      saveTo: "spice",
      ask: "Pedas tak recipe ni?",
      choices: ["Not spicy", "Sikit je", "Sedang-sedang", "Pedas gile"],
    },
    {
      id: "serve_with",
      about: "What to eat it with (nasi putih, ketupat, roti…).",
      saveTo: "note",
      ask: "Best to eat with what?",
    },
    {
      id: "storage",
      about: "How long it keeps, reheating, freezing.",
      saveTo: "note",
      ask: "If got extra, can keep how long? Fridge or freezer?",
    },

    // ---------- Finishing ----------
    {
      id: "secret_tip",
      about: "Their secret tip.",
      saveTo: "note",
      ask: "Last one. Any secret tip? Share a bit lah.",
    },
    {
      id: "photo",
      about: "Ask for a photo (they tap the camera button next to the message box).",
      saveTo: "photo",
      ask: "Got a photo of your {dish}? Tap the camera button beside the chat box.",
    },
  ],

  // Extra lines Petom uses when needed. Leave "" for any you don't want.
  followUps: {
    missing_amount: "How much {ingredient}?", //  An ingredient has no amount.
    unclear_ingredient: "{ingredient} tu apa? Explain sikit, acik tak sure.", //  An ingredient is unclear or can't be translated.
    unclear_step: "acik blur lah. Can explain this part a bit more?", //  A step is hard to follow.
    missing_time: "Roughly how many minutes? Agak-agak je kau jangan kasi sampai seconds.", //  They answered a time question but gave no usable time.
    not_sure: "Takpe, agak-agak je.", //  The cook doesn't know / isn't sure.
    skip_ok: "Okay, we skip this one.", //  The cook wants to skip a question.
    photo_thanks: "Wah, not bad!", //  After they add a photo.
    correction_ok: "Okay, acik changed already.", //  After they correct something.
    off_topic: "Nanti dulu lah. Finish the recipe first. Kau banyak somgeh pulak.", //  Unrelated question.
    ready: "Okay, all done! Check the recipe card. If everything correct, press Publish recipe.", //  Time to publish.
  },

  // Short reactions Petom may put in front of her next question, only when they fit,
  // and never the same one twice in a row.
  reactions: [
    "Wah, sedap.",
    "Okay, noted.",
    "Oh, nice.",
    "Alamak, acik hungry already.",
    "Okay, okay.",
    "Mmm, I like.",
    "Can, can.",
  ],
};

// ---------- Helpers (no need to edit) ----------

const filled = (s) => typeof s === "string" && s.trim().length > 0;

/** Questions that have something written in "ask". */
export const scriptQuestions = () => PETOM_SCRIPT.questions.filter((q) => filled(q.ask));

/** Which must-have lines are still blank. Empty list = Petom is ready. */
export function missingScriptLines() {
  const missing = [];
  if (!filled(PETOM_SCRIPT.greeting)) missing.push("greeting");
  for (const id of ["dish", "cook_name", "ingredients", "steps"]) {
    const q = PETOM_SCRIPT.questions.find((x) => x.id === id);
    if (!q || !filled(q.ask)) missing.push(`questions → ${id}`);
  }
  return missing;
}

/** Petom's opening message: greeting + first question. */
export function openingMessage() {
  const first = scriptQuestions()[0];
  return [PETOM_SCRIPT.greeting.trim(), first?.ask.trim()].filter(Boolean).join("\n\n");
}

// When the AI may use each follow-up. Follow-ups only ever respond to the cook's LATEST answer.
const FOLLOW_UP_WHEN = {
  missing_amount: "The cook's latest answer lists an ingredient with no amount (and it isn't a 'to taste' item). {ingredient} = that ingredient.",
  unclear_ingredient: "An ingredient in the latest answer is unclear, ambiguous (e.g. 'cili': fresh or dried?) or you can't confidently translate it. {ingredient} = the word they used.",
  unclear_step: "The latest answer describes cooking in a way you genuinely can't follow.",
  missing_time: "ONLY right after the cook answered the prep_time or cook_time question without any usable time (e.g. 'not long'). Never because a time is simply not known yet.",
  not_sure: "The cook says they don't know or aren't sure. Then move on.",
  skip_ok: "The cook asks to skip the question. Then move on.",
  photo_thanks: "The cook just added a photo.",
  correction_ok: "The cook corrects something they said earlier.",
  off_topic: "The cook says something unrelated to the recipe.",
  ready: "No questions remain.",
};

/** Follow-ups (with when to use them) and reactions, for the AI's instructions. */
export function scriptLinesForPrompt() {
  const followUps = Object.fromEntries(
    Object.entries(PETOM_SCRIPT.followUps)
      .filter(([, v]) => filled(v))
      .map(([k, v]) => [k, { line: v, useOnlyWhen: FOLLOW_UP_WHEN[k] || "It clearly fits the cook's latest answer." }])
  );
  return { followUps, reactions: PETOM_SCRIPT.reactions.filter(filled) };
}

/** Questions not asked yet, in order (sent with each message so the prompt shrinks as the interview goes on). */
export function remainingQuestions(asked = []) {
  const done = new Set(asked);
  return scriptQuestions()
    .filter((q) => !done.has(q.id))
    .map((q) => ({ id: q.id, saveTo: q.saveTo, about: q.about, ask: q.ask }));
}

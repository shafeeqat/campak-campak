# Campak-Campak

A home for Mom's Malay recipes, plus dishes shared by visitors. Every visitor's recipe is credited *by {their name}*.

It's plain HTML, CSS and JavaScript with no build step. GitHub Pages hosts the site and Firebase (Firestore and Google sign-in) stores the data.

```
index.html      Recipe collection: featured dish, feed, filters, search, "Suggest me what to cook"
recipe.html     A single recipe (recipe.html?id=…, or recipe.html?featured)
add.html        Submit a recipe: Interview with Petom (or a plain form when AI is off)
review.html     Family only: approve or reject recipes visitors have shared
css/styles.css  Design tokens and styles (from template/campak_campak_design_system.md)
js/             firebase-config.js (your keys), firebase.js (data), common.js, one script per page
firestore.rules Security rules (deploy with the Firebase CLI)
worker/         Cloudflare Worker that holds your OpenAI API key (optional AI features)
template/       Original design references (not used by the site)
```

## 1. Set up Firebase (one time)

1. Create a project at <https://console.firebase.google.com>. The free Spark plan is enough.
2. **Build → Firestore Database → Create database.** Start in *production mode* and pick a region near you (for example `asia-southeast1`).
3. **Build → Authentication → Get started → Sign-in method → Google → Enable.**
4. **Authentication → Settings → Authorized domains:** add `<your-github-username>.github.io`. `localhost` is already there.
5. **Project settings → General → Your apps → Add app → Web.** Copy the `firebaseConfig` values into `js/firebase-config.js`.
   These values are safe to commit. The security rules are what protect your data.
6. Deploy the security rules:
   ```sh
   npm install -g firebase-tools
   firebase login
   firebase use --add          # pick your project
   firebase deploy --only firestore:rules
   ```
   You can also paste `firestore.rules` into **Firestore → Rules** in the console and click Publish.

## 2. Make yourself (and Mom) a family admin

Admins can post recipes as **Mom's Kitchen**, choose which dish is featured on the home page, and delete recipes, for example spam.

1. Open the site and click **Family sign in** in the footer. Sign in with Google.
2. In the console, open **Authentication → Users** and copy your **User UID**.
3. In **Firestore → Data**, create a collection named `admins`. Add a document whose **Document ID is that UID**. It can have any field, for example `name: "Shaf"`.
4. Reload the site. The footer now reads "Sign out (family)". The share form shows **Family options**, and each recipe page shows **Family controls**.

## 3. Run locally

Don't double-click the HTML files. Browsers block the scripts on `file://` pages, which leaves dropdowns empty and the preview blank. Serve the folder instead:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## 4. Publish on GitHub Pages

```sh
git init && git add . && git commit -m "Campak-Campak site"
git branch -M main
git remote add origin https://github.com/<you>/campak-campak.git
git push -u origin main
```

Then open **Settings → Pages → Build and deployment**, choose *Deploy from a branch*, then `main` and `/ (root)`. The site goes live at `https://<you>.github.io/campak-campak/`. All links are relative, so it works under that sub-path.

## How data is stored

Each recipe is one document in the `recipes` collection:

| field | notes |
|---|---|
| `title`, `cookName`, `description`, `note` | text |
| `source` | `"mom"` or `"community"`. Only admins can create `"mom"` |
| `featured` | only admins can set it. The home page shows the featured dish, otherwise Mom's newest, otherwise the newest recipe |
| `category`, `cuisine`, `spice` | lists live in `js/common.js` (`CATEGORIES`, `CUISINES`, `SPICE_LEVELS`) |
| `servings`, `prepMins`, `cookMins` | whole numbers |
| `ingredients` | list of lines, for example `"500g beef"`. A leading amount is scaled by the ½x/1x/2x/3x switch |
| `steps` | list of `{ title, text }` |
| `photo` | compressed in the browser to WebP or JPEG (≤ ~500 KB) and stored inline, so no Firebase Storage or paid plan is needed |
| `createdAt` | server timestamp |

**Trade-off of inline photos:** the home page downloads every recipe, photos included, in one go. That's fine for a family collection of up to about 100 photo recipes. If it grows beyond that, move photos to Firebase Storage. Storage requires the Blaze plan, which is pay-as-you-go but usually costs nothing at this scale.

## Approving recipes

Recipes shared by visitors start as **waiting for approval** and are hidden from everyone except family admins. The Firestore rules enforce this, so it can't be bypassed from the browser.

1. Sign in with **Family sign in** in the footer. A **Review recipes** link appears.
2. On **Review recipes**, check each waiting recipe: photo, ingredients, steps and note. You can also open its full page.
3. **Approve** puts it live straight away. **Reject** deletes it.

Recipes posted by family admins, including Mom's Kitchen recipes, go live without approval.

The site doesn't send notifications. Check the Review page now and then; that needs Firebase Cloud Functions, which require the Blaze plan.

Anyone can submit a recipe, so the rules also check every field's type and size, and a hidden form field catches simple spam bots. For stronger protection, turn on **Firebase App Check** with reCAPTCHA Enterprise.

## AI features (optional, OpenAI)

With the AI helper connected, **Petom** (the site's makcik) joins in:
- **"Interview with Petom"** on the Submit a recipe page. Petom asks the cook your questions one at a time and fills in the recipe card as they answer, and the cook can check or edit everything under "Recipe card details" before publishing. She never invents ingredients or amounts. The conversation is saved in that browser until they publish or press "Start over".
- **"Suggest me what to cook"** lets visitors describe a craving. Petom picks up to 3 matching dishes from your recipes and says why each fits.

**Petom's lines:** everything Petom says (greeting, questions, follow-ups, reactions) is written by you in `js/petom-script.js`. The AI only understands the answers, fills in the recipe card and picks your next line. Petom switches on once the greeting and the dish, name, ingredients and steps questions are written; until then the page shows the normal form. After editing the script, redeploy the Worker too (`cd worker && npm run deploy`).

**Petom's picture:** `assets/petom.jpg` (192×192, cropped around her face). To change it, replace that file with another square image; if it's missing she shows as a "P" badge.

Without it, the site works as before: "Submit a recipe" is a normal form and "Suggest" picks a random recipe.

**Your API key must never be in the website files.** GitHub Pages is public, so anyone could copy the key and use up your credit. The key lives in a small Cloudflare Worker (`worker/`). The site calls the Worker, and the Worker calls OpenAI.

### Before you deploy: check your OpenAI account
1. **API key:** create one at <https://platform.openai.com/api-keys>.
2. **Free daily tokens:** under **Settings → Data controls → Sharing**, check which models your free daily tokens cover. Set `OPENAI_MODEL` in `worker/wrangler.toml` to one of them (the default is `gpt-6-luna`). Use beyond the daily allowance, or on other models, is paid from your $5 credit.
3. **Privacy:** with sharing on, OpenAI may use the prompts and answers to train its models. That includes visitors' cravings and everything cooks tell Petom, including their names. Mention it on the site if that matters to your visitors.
4. **Limits:** set a monthly budget, so a burst of visitors can't use up your credit.

### Deploy the Worker (free Cloudflare account)
```sh
cd worker
npm install
npx wrangler login                        # opens the browser to sign in to Cloudflare
npx wrangler secret put OPENAI_API_KEY    # paste your sk-… key when asked
```
Then:
1. In `worker/wrangler.toml`, replace `<your-github-username>` in `ALLOWED_ORIGINS`.
2. Run `npm run deploy` and copy the `https://campak-ai.<something>.workers.dev` URL it prints.
3. Paste that URL into `js/ai-config.js` as `AI_ENDPOINT`, then commit and push.

To test locally, copy `worker/.dev.vars.example` to `worker/.dev.vars`, put your key in it, and run `npm run dev` in `worker/`. Set `AI_ENDPOINT` to the local address it prints. `.dev.vars` is git-ignored.

**Guardrails:**
- The Worker only accepts requests from the websites listed in `ALLOWED_ORIGINS`.
- Each visitor (by IP address) is limited to 20 requests a minute; each Petom reply is one request.
- Request sizes are capped.
- If your credit runs out, visitors see a friendly "resting for today" message instead of an error.

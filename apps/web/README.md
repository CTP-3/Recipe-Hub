# @project/web — the Next.js app

The user-facing web application. A Next.js server-rendered React app.

The app includes the Explore feed, the Cookbook, video-based recipe creation
and the Account page, alongside its API routes and Client Components.

## Public surface

The app is a mobile-first, responsive column with a bottom navigation bar
(Explore, Cookbook, Create, Shop, Account) at every width. See
`docs/specs/app/mobile-shell.md`.

| Route | Method | Purpose |
|---|---|---|
| `/` | GET | Explore: published recipes, search and filter chips |
| `/cookbook`, `/cookbook/cookbooks` | GET | Cookbook: saved Recipes, and Cookbooks (book view) |
| `/shop` | GET | Shopping list |
| `/create` | GET | Make a recipe from a TikTok link or a video; share target (`?url=&text=&title=`) |
| `/account`, `/login` | GET | Profile, Settings link and Log out; signed out, Continue with Google |
| `/account/settings` | GET | Profile, units, default servings, delete account |
| `/create/processing/:jobId` | GET | Job progress, cancel, result or "not a recipe" |
| `/recipe/:id` | GET | Generated recipe detail (no bottom nav) |
| `/my-recipes/saved/:id` | GET | Saved recipe detail |
| `/explore`, `/home`, `/recipes/:id` | GET | Redirect to `/` / `/recipe/:id` (old links) |
| `/upload`, `/my-recipes` | GET | Redirect to `/create` / `/cookbook` (old links) |
| `/manifest.webmanifest`, `/icons/:size` | GET | PWA manifest (with `share_target`) and app icons |
| `/api/cookbooks`, `/api/cookbooks/:id` | GET/POST/PATCH/DELETE | Cookbooks (signed in) |
| `/api/shopping/*` | various | Shopping list (signed in) |
| `/api/nutrition/recipe` | POST | USDA matches for a recipe's ingredients (signed in) |
| `/api/account` | PATCH/DELETE | Account settings, delete account (signed in) |
| `/api/recipes/*` | various | Recipe jobs, saved recipes, publishing, covers |
| `/api/health` | GET | Health check — is the process alive? Can it reach the DB? |
| `/api/auth/*` | GET/POST | Auth.js Google sign-in, callback, session, and sign-out handlers |
| `/auth-test` | GET | Development-only Google sign-in test page |

Sign-in starts from the Account tab (or `/api/auth/signin/google`). Saving,
cookbooks, the shopping list and publishing require a session; making a recipe does not. The
development-only `/auth-test` page is available by direct URL but is not
linked from navigation.

## Sharing a TikTok to Recipe Hub

`/create` accepts a shared link: it looks for a TikTok URL in the `url`,
`text` and `title` query params (the whole shared message is fine) and offers
"Make a recipe from this link?". Example:
`http://localhost:3000/create?text=Look%20https%3A%2F%2Fvm.tiktok.com%2FZMabc123%2F`.

### Android (installed PWA)

The manifest registers a Web Share Target, so once Recipe Hub is installed
Android lists it in the share sheet. This needs the site served over HTTPS
(any deployed URL; `localhost` works only on the same device).

1. Open the deployed site in Chrome on Android.
2. Menu (⋮) → **Install app** (or **Add to Home screen** → Install).
3. In TikTok, open a video → **Share** → **More** (or the system share
   sheet) → **Recipe Hub**.
4. Recipe Hub opens on Create with the link offered; tap **Make a recipe**.

If Recipe Hub is missing from the share sheet, check Chrome DevTools →
Application → Manifest on the deployed site for installability errors, then
uninstall and reinstall the app (Android caches the share target at install).

### iPhone (Shortcuts)

iOS Safari does not support Web Share Target, so use a Shortcut that opens
Recipe Hub with the link. Replace `<our-domain>` with the deployed domain.

1. Open the **Shortcuts** app → **+** to create a shortcut, name it
   **Recipe Hub**.
2. Tap the **ⓘ** (details) button → turn on **Show in Share Sheet**. Set
   **Receive** to **URLs** and **Text** from the Share Sheet; if there is no
   input, choose **Ask For** → Text.
3. Add the action **URL Encode** (input: **Shortcut Input**, mode: Encode).
4. Add **Text** with:
   `https://<our-domain>/create?text=` followed by the **URL Encoded Text**
   variable.
5. Add **Open URLs** (input: the Text from step 4).
6. In TikTok: **Share** → **More**/share sheet → **Recipe Hub**. Safari opens
   Create with the link offered.

Sending the link in `text` (rather than `url`) lets the shortcut pass TikTok's
whole share message; `/create` finds the link inside it either way.

## Dependencies

- `@project/db` — the Prisma client and generated types
- `@project/services` — queue, storage, and notify adapters
- `@project/domain` — Zod schemas and database queries (empty on main, populated on example branches)
- `@project/auth` — Google OAuth handlers and session-derived `currentUserId()`
- `@project/log` — pino logger

## Consumers

Users with a browser. No other app or package imports from `@project/web`.

## Local dev

```bash
pnpm dev:web     # starts the Next.js dev server
```

The dev server expects a Postgres server and Azurite running alongside it.
Start everything together with `pnpm dev` from the repo root. The dev server
uses Turbopack (`--turbopack`).

## When it changes

- A new route goes in `app/api/`.
- A new Client Component goes in `components/`.
- Routes are Server Components. Forms and interactivity are Client Components.
  The split is Week 5's topic.
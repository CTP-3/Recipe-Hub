---
type: feature
---
# Account shows the profile and Settings; Settings holds preferences and account deletion

## Why
The Account tab should be quick: who is signed in, where the settings
are, and how to log out. Preferences and the irreversible "delete my data"
action belong one level down, behind a deliberate step.

## Where it lives
- `apps/web/app/account/page.tsx` — Account and the log-in screen
  (`/login` redirects here).
- `apps/web/app/account/settings/page.tsx`,
  `apps/web/components/account/SettingsScreen.tsx` — Settings.
- `apps/web/app/api/account/route.ts` — `PATCH` settings, `DELETE` account.
- `packages/domain/src/account.ts` — `accountSettingsSchema`,
  `getAccountSettings`, `updateAccountSettings`, `deleteAccount`.
- `packages/db/prisma/schema.prisma` — `User.units`, `User.defaultServings`;
  migration `20261207120000_cookbooks_and_preferences.sql`.
- Tests: `tests/account-settings.test.ts`.

## Behavior
- **Signed in**, `/account` shows "Account", the profile row (Google avatar
  or a person icon, name in Fraunces, email), one **Settings** row linking
  to `/account/settings`, and an outlined terracotta **Log out** that ends
  the session and returns to Explore. Nothing else.
- **Signed out**, `/account` is the log-in screen: "Welcome back", "Log in
  to keep your recipes, cookbooks and shopping list", and **Continue with
  Google**, which signs in (creating the account the first time) and
  returns to `/account`. When Google sign-in is not configured, a note says
  so instead.
- `/account/settings` (signed out → `/account`; no bottom navigation, a
  back button to Account) has three groups:
  - **Profile** — Name (tap to edit inline; 1–80 characters, saved on
    Enter or leaving the field; empty shows an error) and Email (read
    only), with "Your email and password are managed by your Google
    account."
  - **Preferences** — **Units**: US or Metric (a radio group), stored on
    the account. **Default servings**: "As written" or 1–12; recipe pages
    that state their servings open at this number (see
    [cookbook.md](../recipes/cookbook.md)).
  - **Data** — **Delete my account and data** asks "Delete your account
    and data?" with what is removed, then **Yes, delete everything** or
    Cancel. Deleting signs the user out and goes to Explore.
- `PATCH /api/account { name?, units?, defaultServings? }` changes the
  caller's own settings (200 `{ settings }`). An unknown field, an empty
  body, a name outside 1–80 characters, units other than `us` / `metric`
  or servings outside 1–48 (or null) is 400 `INVALID_SETTINGS`.
- `DELETE /api/account` (204) removes, in one transaction, the user, their
  sessions and accounts, saved recipes, cookbooks, shopping list, the
  recipes they own (including published ones, which leave Explore and other
  users' saved lists) and the jobs that produced them; jobs they requested
  whose recipe belongs to someone else are kept but no longer name them.
  Cover images and uploaded videos are then deleted from storage.
- Both routes act only on the session user (no id is accepted) and return
  401 when signed out.

## Examples

| State / input | Behavior |
|---|---|
| Signed in, open `/account` | Profile row, Settings, Log out. |
| Signed out, open `/login` | Redirects to `/account`: "Welcome back", Continue with Google. |
| Default servings 6, open a 4-serving recipe | Stepper starts at 6 servings. |
| Default servings 6, recipe without servings | Starts at 1× batch. |
| `PATCH { "units": "imperial" }` | 400 `INVALID_SETTINGS`. |
| `PATCH { "userId": "…", "name": "x" }` | 400 (unknown field). |
| Delete, then Cancel | Nothing changes. |
| Delete, confirm | 204; signed out; the user's recipes and lists are gone. |

## Verify
- `pnpm test` (`tests/account-settings.test.ts`: validation, own-row update,
  deletion of the user's data while another user's data stays),
  `pnpm typecheck`, `pnpm build`.
- Signed in: rename, switch units, set default servings and open a recipe;
  delete a throwaway account and confirm it can no longer load
  `/cookbook`.
- Keyboard only: every row, radio and button is reachable with a visible
  focus ring; the delete confirmation can be cancelled.

## Constraints & decisions
- Sign-in stays Google-only, so there is no password row; the Profile note
  points people to Google for email and password changes.
- The Units preference is stored but recipe amounts are not converted yet:
  conversion needs per-ingredient densities and is a separate feature.
- Deleting an account removes the recipes it owns even when published,
  because they are the user's data; keeping them would need an "orphaned"
  owner the schema does not have.

## Out of scope
- Converting recipe amounts between US and metric.
- Changing email or avatar inside Recipe Hub.
- Exporting account data.

---
type: feature
---
# Recipe Hub is a mobile-first app with a bottom navigation bar

## Why
Most people find recipes on their phone, often straight from TikTok. A
phone-shaped layout with thumb-reachable navigation, and an installable app
that appears in the share sheet, makes turning a video into a recipe a
two-tap job.

## Where it lives
- `apps/web/app/layout.tsx` — fonts, theme metadata, fluid app column.
- `apps/web/app/globals.css` — design tokens (colours, fonts, shadows),
  the patterned background (`.decor-bg`), focus ring, the cookbook book
  animations and reduced-motion rules.
- `apps/web/components/BottomNav.tsx` — the five-item bottom navigation.
- `apps/web/components/Sheet.tsx` — the shared bottom sheet.
- `apps/web/components/icons.tsx`, `apps/web/components/illustrations.tsx` —
  original line icons and empty-state illustrations.
- `apps/web/app/manifest.ts`, `apps/web/app/icons/[size]/route.tsx` — PWA
  manifest, share target and generated PNG icons.
- `apps/web/app/page.tsx`, `apps/web/app/home/page.tsx`,
  `apps/web/app/upload/page.tsx`, `apps/web/app/my-recipes/page.tsx`,
  `apps/web/app/login/page.tsx`, `apps/web/app/cookbook/shopping/page.tsx` —
  redirects from older or alternative URLs.
- `apps/web/lib/session.ts` — reading the signed-in user without failing when
  auth is not configured.

## Behavior
- Every page renders inside a fluid single column: full width on phones,
  at most 45rem (720px) wide and centred on the cream page on tablets and
  desktops, so rows never stretch across a wide screen. The bottom
  navigation and the recipe save bar match the column width. Screens have
  20px side padding and content starts 56px from the top.
- A fixed bottom navigation (surface background, 1.5px `#E2DAC0` top
  border, bottom safe area added) has five evenly spaced items, left to
  right: Explore (`/`, home icon), Cookbook (`/cookbook`, open-book icon),
  Create (`/create`), Shop (`/shop`, cart icon) and Account (`/account`,
  person icon), each with a 0.75rem bold label under the icon. The active
  item is emerald with a 52x30 sage-light pill behind its icon and
  `aria-current="page"`; inactive items are secondary text. Create is a
  56px emerald circle with a white plus, raised above the bar, labelled
  "Create" in emerald. `/my-recipes/saved/:id` highlights Cookbook and
  `/login` highlights Account. The bottom bar is the navigation at every
  width; on wide screens it stays centred under the 45rem column.
- Full-screen flows hide the navigation and bring their own controls:
  recipe pages (`/recipe/:id`, their own bottom bar, see
  [cookbook.md](../recipes/cookbook.md)), job processing
  (`/create/processing/:id`) and Settings (`/account/settings`, back button).
- Behind everything is a subtle repeating pattern of line icons (leaf,
  whisk, lemon, spoon) in sage at 45% stroke opacity on the cream
  background. It is a CSS background on the body, so it never takes pointer
  events and sits under all content; cards and rows are opaque surfaces, so
  text contrast is unchanged.
- The navigation and page content respect the device safe areas
  (`env(safe-area-inset-bottom)` / `-top`); page content is padded so the
  navigation or Save bar never covers it.
- Headings and recipe names use Fraunces 600/700; everything else uses
  Nunito 400/600/700. Both are self-hosted by `next/font` at build time.
- Colours are CSS variables from named tokens: cream `#F7F3E8` (background),
  surface `#FFFDF6`, card border `#E2DAC0`, input border `#CFC8AE`, row
  divider `#EFE8D2`, text `#17372A`, secondary text `#546357`, emerald
  `#0B6B3A`, sage `#9CAF88`, sage-light `#DDE5D0`, chip `#E3EAD7`,
  terracotta `#C4693D` (fills only), terracotta text `#A44E26`, segmented
  track `#E8E3D0`, and pastels blush `#F3D6CE`, mint `#D8E6CC`, sand
  `#E8DFCB` and sky `#D6E3EA`.
- Icons are 2px line icons with round caps and joins (Lucide shapes). Dish
  art is the design's original SVGs (`components/illustrations.tsx`).
  Ingredients have no icons.
- Bottom sheets (`Sheet.tsx`) are modal `<dialog>`s: the page behind is
  dimmed and inert, focus stays inside, Escape, the close button and a tap on
  the backdrop close them.
- Interactive controls are at least 44px tall or wide, keyboard focus shows a
  3px emerald outline, a "Skip to content" link is the first focusable
  element, and animations and transitions are effectively disabled under
  `prefers-reduced-motion: reduce`.
- Old URLs redirect: `/explore` and `/home` → `/`; `/recipes/:id` →
  `/recipe/:id`; `/upload` → `/create`;
  `/my-recipes` → `/cookbook`, `?tab=create` → `/create`, other query params
  carried over; `/cookbook?tab=boards` → `/cookbook/cookbooks`;
  `/cookbook/shopping` and `/cookbook?tab=shopping` → `/shop`; `/login` →
  `/account`.
- The app is an installable PWA. `/manifest.webmanifest` names it "Recipe
  Hub", starts at `/`, displays standalone, uses the emerald theme colour
  `#0B6B3A` and background `#F7F3E8`, and lists 192px, 512px and maskable 512px PNG
  icons served from `/icons/192`, `/icons/512` and `/icons/maskable-512`
  (`/icons/180` is the Apple touch icon; other sizes return 404).
- The manifest's `share_target` sends shared `title`, `text` and `url` to
  `/create` with GET, so on Android an installed Recipe Hub appears in the
  share sheet. What `/create` does with them is in
  [share-link-create.md](../recipes/share-link-create.md).

## Examples

| State / input | Behavior |
|---|---|
| Open `/` | Explore, highlighted in the nav; the nav reads Explore, Cookbook, Create, Shop, Account. |
| Open `/shop` | The shopping list, Shop highlighted. |
| Open `/account/settings` | Settings with a back button and no bottom nav. |
| Open `/recipes/abc` | Redirects to `/recipe/abc`, which has no bottom nav. |
| Open `/my-recipes?tab=create&resumeSave=1` | Redirects to `/create?resumeSave=1`. |
| Desktop browser 1440px wide | The app is a centred 720px column. |
| Phone 390px wide | The column is the full screen width; no horizontal scrolling. |
| Keyboard Tab from page load | "Skip to content" appears first, then the page, then the bottom nav. |
| `GET /icons/99` | 404. |
| Install on Android Chrome over HTTPS, share a TikTok | Recipe Hub is listed in the share sheet; choosing it opens `/create` with the shared text. |

## Verify
- `pnpm test`, `pnpm typecheck`, `pnpm build`.
- `curl -s localhost:3000/manifest.webmanifest` shows the name, colours,
  icons and `share_target`; `curl -I localhost:3000/icons/512` returns
  `image/png`.
- In Chrome DevTools at 390, 820, 1180 and 1440px wide, check there is no
  horizontal scrolling. At 390×844, visit each tab: the active tab is
  highlighted and no content hides behind the nav. Repeat with "Emulate CSS
  prefers-reduced-motion: reduce" and confirm nothing animates.
- Keyboard-only pass: every control is reachable and shows a focus ring.
- DevTools → Application → Manifest shows no installability errors.

## Constraints & decisions
- No service worker and no offline mode: current Chrome installs a PWA
  without one, and a caching worker would risk serving stale recipe and auth
  pages. Offline support would be a separate decision.
- Icons are generated by `next/og` so there are no binary image files to keep
  in sync with the palette.
- The top navigation bar was removed; sign-in and sign-out live on the
  Account tab (see [sign-in.md](../auth/sign-in.md)).
- iOS Safari does not support Web Share Target; iOS users use a Shortcut that
  opens `/create?url=…` (see `apps/web/README.md`).

## Out of scope
- Tab content: [discovery.md](../recipes/discovery.md),
  [cookbook.md](../recipes/cookbook.md),
  [share-link-create.md](../recipes/share-link-create.md),
  [sign-in.md](../auth/sign-in.md).
- Native apps and push notifications do not exist.

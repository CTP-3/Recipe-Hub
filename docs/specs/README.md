---
type: infrastructure
---
# Specs — per-subsystem specifications

These documents describe how each subsystem behaves: its flow, boundaries,
error states, and testing strategy. They evolve with the code and reference
the ADRs that shaped them.

Specs use a `type:` frontmatter tag: `infrastructure` (cross-cutting,
on every branch) or `feature` (application behavior, under `docs/specs/<domain>/`).

**New feature specs start from [`_template-feature.md`](_template-feature.md)**
(every section required); **new infrastructure specs start from
[`_template-infrastructure.md`](_template-infrastructure.md)** (fixed opening
and closing — Purpose, then Verify + Key ADRs — with a free-form middle that
fits the content). A spec is born in the working session that builds
the behavior: drafted from its issue, reviewed and corrected, landed in the
same PR as the code. From then on it is evergreen — the PR that changes the
behavior updates the spec. Linkage is one-way: issues cite specs; specs never
store issue state. See [CONTRIBUTING](../../CONTRIBUTING.md) for the full arc.

| Doc | Type | What it covers | Key ADRs |
|---|---|---|---|
| [monorepo](monorepo.md) | infrastructure | Apps vs packages layout, dependency rules, `@project` scope placeholder | 0001, 0009 |
| [seams](seams.md) | infrastructure | The unifying seam pattern: local stand-in by default, real cloud via env var | 0005, 0008, 0003 |
| [storage](storage.md) | infrastructure | Local-vs-real Azure pattern across blob and queue | 0006, 0008, 0005 |
| [web](web.md) | infrastructure | Health endpoint, async-honesty UI standard, server entry ritual + error shape (404-not-403) | 0003, 0009 |
| [auth](auth.md) | infrastructure | Google OAuth and database-session identity | 0003 |
| [deploy](deploy.md) | infrastructure | One-server Docker Compose topology behind Caddy, env config, rate limits, upload and SSRF protections | 0012, 0008 |
| [observability](observability.md) | infrastructure | Structured logs, request IDs, what gets measured | — |

### Items domain (`items/`)

| Doc | Type | What it covers | Key ADRs |
|---|---|---|---|
| [list](items/list.md) | feature | List my items, scoped by user, excludes soft-deleted | 0009, 0003 |
| [create](items/create.md) | feature | Create an item with Zod validation + CREATED event | 0009 |
| [detail](items/detail.md) | feature | View item detail, ownership, lightbox | 0009 |
| [attachment](items/attachment.md) | feature | Upload/download image, blob storage, MIME validation | 0006, 0008 |
| [thumbnail](items/thumbnail.md) | feature | Worker thumbnail generation with sharp, queue pipeline | 0006, 0007, 0008 |
| [live-progress](items/live-progress.md) | feature | SSE live progress for thumbnail pipeline, pg_notify fan-out | 0007, 0005 |

### App shell (`app/`)

| Doc | Type | What it covers | Key ADRs |
|---|---|---|---|
| [mobile-shell](app/mobile-shell.md) | feature | Responsive layout, five-item bottom navigation, cream background, sheets, design tokens, PWA manifest + share target, legacy redirects | — |

### Recipes domain (`recipes/`)

| Doc | Type | What it covers | Key ADRs |
|---|---|---|---|
| [discovery](recipes/discovery.md) | feature | Explore feed: 12 newest as photo cards, server-side search by title or creator with Show more, filter chips | — |
| [cookbook](recipes/cookbook.md) | feature | Cookbook (Recipes / Cookbooks) and recipe detail: ingredient rows, servings scaling, Save to cookbook | — |
| [cookbooks](recipes/cookbooks.md) | feature | Owner-scoped cookbooks with icons, the new-cookbook sheet and the book view | 0009 |
| [share-link-create](recipes/share-link-create.md) | feature | Create from a pasted/shared TikTok link or upload, clipboard offer, processing screen, cancel, not-a-recipe screen | — |
| [video-recipes](recipes/video-recipes.md) | feature | One shared recipe per video, automatic Explore publishing, admin unpublish, cover change and edit, new-recipe limit, cover images, bookmarks, not-a-recipe rejection, cancel | — |
| [nutrition-lookup](recipes/nutrition-lookup.md) | feature | USDA matches per recipe and the per-serving Nutrition card above a counted-share threshold | 0009 |
| [shopping-list](recipes/shopping-list.md) | feature | Shop: one shopping list per recipe, scaled to the chosen servings | 0009 |
### Account (`account/`)

| Doc | Type | What it covers | Key ADRs |
|---|---|---|---|
| [settings](account/settings.md) | feature | Account page, log-in screen, Settings (profile, units, default servings, delete account) | 0003, 0009 |

### Nutrition reference (`nutrition/`)

| Doc | Type | What it covers | Key ADRs |
|---|---|---|---|
| [usda-api-lookup](nutrition/usda-api-lookup.md) | reference | USDA routes, Python endpoints, `USDA_API_KEY` setup and local curl checks | — |

Feature specs live under `docs/specs/<domain>/`, grouped by the domain they
describe. In this template repo the `items/` domain is a worked demonstration;
an application built from this template keeps its own domains on `main`.

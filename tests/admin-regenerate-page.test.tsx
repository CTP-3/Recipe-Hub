// Admins can open any recipe (docs/specs/recipes/video-recipes.md, "Admins
// can open any recipe"): /recipe/:id renders an unpublished recipe for an
// admin with the "Unpublished" note and Regenerate from video, while other
// users keep the existing rule (not-found unless they contributed or saved
// it). The Create "already made" screen offers Open recipe (admin) to admins
// only. Real domain on PGlite; session mocked.

import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ session: null as { user: { id: string; email?: string } } | null }));
class NotFound extends Error {}
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFound("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../packages/auth/src/auth", () => ({ auth: vi.fn(async () => state.session) }));

let domain: typeof import("@project/domain");
let prisma: import("@project/db").PrismaClient;
let RecipePage: typeof import("../apps/web/app/recipe/[id]/page").default;
let AlreadyPage: typeof import("../apps/web/app/create/already/[recipeId]/page").default;
let recipeId: string;

const ADMIN = { user: { id: "page-admin", email: "chef@example.com" } };
const MEMBER = { user: { id: "page-member", email: "member@example.com" } };
const OWNER = { user: { id: "page-owner", email: "owner@example.com" } };
const NOTE = "Unpublished — not on Explore. Only admins, its contributor and people who saved it can open it.";

const renderRecipe = async () => renderToStaticMarkup(await RecipePage({ params: Promise.resolve({ id: recipeId }) }));
const renderAlready = async () =>
  renderToStaticMarkup(await AlreadyPage({ params: Promise.resolve({ recipeId }) }));

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  process.env.ADMIN_EMAILS = "chef@example.com";
  delete process.env.DATABASE_URL;
  domain = await import("@project/domain");
  prisma = (await import("@project/db")).prisma;
  RecipePage = (await import("../apps/web/app/recipe/[id]/page")).default;
  AlreadyPage = (await import("../apps/web/app/create/already/[recipeId]/page")).default;
  for (const { user } of [ADMIN, MEMBER, OWNER]) {
    await prisma.user.upsert({ where: { id: user.id }, create: { id: user.id }, update: {} });
  }
}, 30_000);

let counter = 0;
beforeEach(async () => {
  const made = await domain.createOrReuseVideoSource({
    ...(await domain.normalizeVideoUrl(`https://www.tiktok.com/@cook/video/${Date.now()}${++counter}`)),
    requestedById: OWNER.user.id,
    accessToken: domain.createVideoAccessToken(),
  });
  await domain.markVideoSourceProcessing(made.source.id);
  recipeId = (
    await domain.completeVideoSource(made.source.id, {
      recipe: { title: "Dough Only Rolls", ingredients: [{ name: "flour", quantity: 4, unit: "cups" }], instructions: ["Knead."] },
    })
  ).id;
  await domain.unpublishGeneratedRecipe(recipeId);
});

describe("/recipe/:id for an unpublished recipe", () => {
  it("renders for an admin who neither made nor saved it, with the note and Regenerate", async () => {
    state.session = ADMIN;
    const markup = await renderRecipe();
    expect(markup).toContain("Dough Only Rolls");
    expect(markup).toContain(NOTE);
    expect(markup).toContain("Regenerate from video");
  });

  it("is the not-found page for any other signed-in user, and when signed out", async () => {
    for (const session of [MEMBER, null]) {
      state.session = session;
      await expect(renderRecipe()).rejects.toBeInstanceOf(NotFound);
    }
  });

  it("still renders for its contributor, without admin controls or the note", async () => {
    state.session = OWNER;
    const markup = await renderRecipe();
    expect(markup).toContain("Dough Only Rolls");
    expect(markup).not.toContain(NOTE);
    expect(markup).not.toContain("Regenerate from video");
  });

  it("shows no note on a published recipe", async () => {
    await prisma.generatedRecipe.update({ where: { id: recipeId }, data: { visibility: "PUBLIC" } });
    state.session = ADMIN;
    const markup = await renderRecipe();
    expect(markup).not.toContain(NOTE);
    expect(markup).toContain("Regenerate from video");
  });
});

describe("Create · already made, for an unpublished recipe", () => {
  it("offers Open recipe (admin) to an admin", async () => {
    state.session = ADMIN;
    const markup = await renderAlready();
    expect(markup).toContain("This recipe isn&#x27;t available");
    expect(markup).toContain("Open recipe (admin)");
    expect(markup).toContain(`href="/recipe/${recipeId}"`);
  });

  it("shows a non-admin the unchanged screen, with no link to the recipe", async () => {
    state.session = MEMBER;
    const markup = await renderAlready();
    expect(markup).toContain("This recipe isn&#x27;t available");
    expect(markup).not.toContain("Open recipe");
    expect(markup).not.toContain(recipeId);
  });
});

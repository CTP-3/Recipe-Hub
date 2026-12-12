// /recipe/:id/edit checks admin status on the server: a non-admin, a
// signed-out visitor, or an unknown recipe gets the not-found page (the same
// as the API), and the recipe is not even loaded for a non-admin. An admin
// gets the form, prefilled from the stored recipe.

import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string } } | null,
  getRecipeForAdminEdit: vi.fn(),
}));

class NotFound extends Error {}
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFound("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("../packages/auth/src/auth", () => ({ auth: vi.fn(async () => state.session) }));
vi.mock("@project/domain", async () => {
  const admin = await vi.importActual<typeof import("../packages/domain/src/admin")>("../packages/domain/src/admin");
  return { isAdmin: admin.isAdmin, getRecipeForAdminEdit: state.getRecipeForAdminEdit };
});

let Page: typeof import("../apps/web/app/recipe/[id]/edit/page").default;
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(async () => {
  process.env.ADMIN_EMAILS = "chef@example.com";
  Page = (await import("../apps/web/app/recipe/[id]/edit/page")).default;
});

beforeEach(() => {
  state.getRecipeForAdminEdit.mockReset().mockResolvedValue({
    id: "r1",
    title: "Soup",
    recipe: { title: "Soup", ingredients: [{ name: "onion", quantity: 1, unit: null }], instructions: ["Simmer."] },
  });
});

describe("/recipe/:id/edit", () => {
  it("renders the not-found page for a non-admin without loading the recipe", async () => {
    state.session = { user: { id: "member", email: "member@example.com" } };
    await expect(Page(params("r1"))).rejects.toBeInstanceOf(NotFound);
    expect(state.getRecipeForAdminEdit).not.toHaveBeenCalled();
  });

  it("renders the not-found page when signed out", async () => {
    state.session = null;
    await expect(Page(params("r1"))).rejects.toBeInstanceOf(NotFound);
    expect(state.getRecipeForAdminEdit).not.toHaveBeenCalled();
  });

  it("renders the not-found page for an unknown recipe", async () => {
    state.session = { user: { id: "admin", email: "Chef@example.com" } };
    state.getRecipeForAdminEdit.mockResolvedValueOnce(null);
    await expect(Page(params("missing"))).rejects.toBeInstanceOf(NotFound);
  });

  it("renders the prefilled form for an admin", async () => {
    state.session = { user: { id: "admin", email: "chef@example.com" } };
    const element = (await Page(params("r1"))) as unknown as {
      props: { recipeId: string; initial: { title: string; ingredients: { name: string }[]; steps: { text: string }[] } };
    };
    expect(element.props.recipeId).toBe("r1");
    expect(element.props.initial.title).toBe("Soup");
    expect(element.props.initial.ingredients.map((row) => row.name)).toEqual(["onion"]);
    expect(element.props.initial.steps.map((row) => row.text)).toEqual(["Simmer."]);
  });

  it("renders labelled controls: Save, Cancel, add buttons, and move buttons disabled at the ends", async () => {
    state.session = { user: { id: "admin", email: "chef@example.com" } };
    state.getRecipeForAdminEdit.mockResolvedValueOnce({
      id: "r1",
      title: "Soup",
      recipe: { title: "Soup", ingredients: ["1 onion"], instructions: ["Chop.", "Simmer."], tips: ["Salt well."] },
    });
    const markup = renderToStaticMarkup(await Page(params("r1")));
    for (const text of ["Edit recipe", "Save", "Cancel", "Add ingredient", "Add step", "Add tip", "Ingredient 1 name"]) {
      expect(markup).toContain(text);
    }
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move step 1 up"/);
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move step 2 down"/);
    expect(markup).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move step 1 down"/);
  });
});

// PUT /api/admin/recipes/:id on PGlite: admins only (404 otherwise), input
// validated in packages/domain with the extraction's limits, the edit merged
// into the stored recipe with updatedAt moved and bookmark titles updated in
// the same transaction, and the result still readable by the recipe page,
// its scaler and its nutrition inputs. Also the edit form's pure helpers.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { describeIngredient } from "../apps/web/components/RecipeDetail";
import { toEditBody, toEditForm } from "../apps/web/lib/recipe-edit-form";

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string } } | null,
}));
vi.mock("../packages/auth/src/auth", () => ({ auth: vi.fn(async () => state.session) }));

let prisma: import("@project/db").PrismaClient;
let domain: typeof import("@project/domain");
let put: typeof import("../apps/web/app/api/admin/recipes/[id]/route").PUT;
let recipeId: string;

const ADMIN = { user: { id: "admin-user", email: "chef@example.com" } };
const MEMBER = { user: { id: "member-user", email: "member@example.com" } };

const STORED = {
  title: "Fried Rice",
  description: null,
  servings: 3,
  prep_time: "10 min",
  prep_minutes: 10,
  cook_time: "15 min",
  cook_minutes: 15,
  ingredients: [
    { name: "rice", quantity: 2, unit: "cups", estimated: false, said: "two cups of rice", notes: null },
    { name: "salt", quantity: "to taste", unit: null, estimated: false, said: null, notes: null },
  ],
  instructions: [
    { step: 1, instruction: "Cook rice." },
    { step: 2, instruction: "Fry it." },
  ],
  steps: ["Cook rice.", "Fry it."],
  tips: ["Use cold rice."],
  equipment: ["wok"],
  temperature: "high heat",
  dietary_tags: ["vegetarian"],
  missing_information: [],
};

const VALID = {
  title: "  Egg Fried Rice ",
  description: "Quick and crispy.",
  prepMinutes: 5,
  cookMinutes: 12,
  servings: 2,
  ingredients: [
    { name: "rice", quantity: "1 1/2", unit: "cups", estimated: false, said: null, notes: null },
    { name: "eggs", quantity: "2", unit: null },
    { name: "soy sauce", quantity: "about a splash", unit: null, estimated: true, said: "a splash", notes: "estimate" },
  ],
  steps: ["Fry the eggs.", "Add the rice."],
  tips: [],
};

function send(id: string, body: unknown) {
  return put(
    new Request(`http://localhost/api/admin/recipes/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}
const read = () => prisma.generatedRecipe.findUniqueOrThrow({ where: { id: recipeId } });

beforeAll(async () => {
  process.env.PGLITE_DATA_DIR = "memory://";
  process.env.ADMIN_EMAILS = "chef@example.com";
  delete process.env.DATABASE_URL;
  prisma = (await import("@project/db")).prisma;
  domain = await import("@project/domain");
  ({ PUT: put } = await import("../apps/web/app/api/admin/recipes/[id]/route"));
  await prisma.user.create({ data: { id: "saver" } });
}, 30_000);

beforeEach(async () => {
  state.session = ADMIN;
  await prisma.savedRecipe.deleteMany({});
  await prisma.generatedRecipe.deleteMany({});
  await prisma.videoSource.deleteMany({});
  const source = await prisma.videoSource.create({
    data: { sourceType: "LINK", platform: "tiktok", sourceHash: `admin-edit-${Date.now()}`, status: "READY" },
  });
  recipeId = (
    await prisma.generatedRecipe.create({
      data: {
        videoSourceId: source.id,
        title: STORED.title,
        recipe: STORED,
        transcript: "the transcript",
        visibility: "PUBLIC",
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    })
  ).id;
  await prisma.savedRecipe.create({
    data: { userId: "saver", fingerprint: "fp", title: STORED.title, generatedRecipeId: recipeId },
  });
});

describe("PUT /api/admin/recipes/:id", () => {
  it("is 404 for a non-admin or signed-out caller, and saves nothing", async () => {
    for (const session of [MEMBER, null]) {
      state.session = session;
      const response = await send(recipeId, VALID);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    }
    expect((await read()).title).toBe("Fried Rice");
  });

  it("is 404 for an unknown recipe", async () => {
    expect((await send("no-such-recipe", VALID)).status).toBe(404);
  });

  it("saves a valid edit, keeps the other fields, moves updatedAt and renames bookmarks", async () => {
    const response = await send(recipeId, VALID);
    expect(response.status).toBe(204);

    const saved = await read();
    expect(saved.title).toBe("Egg Fried Rice");
    expect(saved.updatedAt.getTime()).toBeGreaterThan(Date.parse("2026-01-01T00:00:00.000Z"));
    expect(saved.transcript).toBe("the transcript");
    expect(saved.visibility).toBe("PUBLIC");
    expect(saved.recipe).toEqual({
      ...STORED,
      title: "Egg Fried Rice",
      description: "Quick and crispy.",
      servings: 2,
      prep_minutes: 5,
      prep_time: "5 min",
      cook_minutes: 12,
      cook_time: "12 min",
      ingredients: [
        { name: "rice", quantity: "1 1/2", unit: "cups", estimated: false, said: null, notes: null },
        { name: "eggs", quantity: 2, unit: null, estimated: false, said: null, notes: null },
        { name: "soy sauce", quantity: "about a splash", unit: null, estimated: true, said: "a splash", notes: "estimate" },
      ],
      instructions: [
        { step: 1, instruction: "Fry the eggs." },
        { step: 2, instruction: "Add the rice." },
      ],
      steps: ["Fry the eggs.", "Add the rice."],
      tips: [],
    });
    expect((await prisma.savedRecipe.findFirstOrThrow({ where: { generatedRecipeId: recipeId } })).title).toBe(
      "Egg Fried Rice",
    );
  });

  it("leaves an edited recipe readable by the page, the scaler and the nutrition inputs", async () => {
    await send(recipeId, VALID);
    const saved = await read();
    const page = domain.savedRecipePayloadSchema.safeParse({ recipe: saved.recipe, transcript: "", ocrCandidates: [], model: "" });
    expect(page.success).toBe(true);
    const [rice, eggs] = page.success ? page.data.recipe.ingredients : [];
    // Servings 2 → 4 doubles every amount.
    expect(describeIngredient(rice, 2).amount).toBe("3 cups");
    expect(describeIngredient(eggs, 2).amount).toBe("4");
  });

  it.each([
    [{ ...VALID, title: "   " }, "The title is required."],
    [{ ...VALID, steps: ["Fry.", "  "] }, "Step 2 is empty."],
    [{ ...VALID, prepMinutes: 1.5 }, "Prep time must be a whole number of minutes, or empty."],
    [{ ...VALID, servings: 0 }, "Servings must be a whole number of 1 or more, or empty."],
    [{ ...VALID, ingredients: [{ name: "", quantity: null, unit: null }] }, "Ingredient 1 needs a name."],
    [{ ...VALID, ingredients: [{ name: "salt", quantity: null, unit: null, estimated: true }] }, "Ingredient 1 is marked as an estimate but has no amount."],
    [{ ...VALID, tips: ["x".repeat(5_001)] }, "Tip 1 is too long (5 000 characters at most)."],
    [{ ...VALID, visibility: "PRIVATE" }, "The edit has a field that cannot be changed."],
  ])("refuses invalid input with 400 and a message, saving nothing (%#)", async (body, message) => {
    const response = await send(recipeId, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "INVALID_REQUEST", message } });
    expect((await read()).title).toBe("Fried Rice");
  });

  it("saves sections, numbering steps from 1 within each, and the page schema accepts them", async () => {
    const response = await send(recipeId, {
      ...VALID,
      ingredients: [
        { name: "flour", quantity: "4", unit: "cups", section: "Dough" },
        { name: "butter", quantity: "1/2", unit: "cup", section: " Filling " },
        { name: "salt", quantity: null, unit: null, section: "  " },
      ],
      steps: [
        { text: "Mix.", section: "Dough" },
        { text: "Rise.", section: "Dough" },
        { text: "Spread.", section: "Filling" },
        "Bake.",
      ],
    });
    expect(response.status).toBe(204);

    const recipe = (await read()).recipe as Record<string, unknown>;
    expect(recipe.ingredients).toEqual([
      { name: "flour", quantity: 4, unit: "cups", estimated: false, said: null, notes: null, section: "Dough" },
      { name: "butter", quantity: "1/2", unit: "cup", estimated: false, said: null, notes: null, section: "Filling" },
      { name: "salt", quantity: null, unit: null, estimated: false, said: null, notes: null },
    ]);
    expect(recipe.instructions).toEqual([
      { step: 1, instruction: "Mix.", section: "Dough" },
      { step: 2, instruction: "Rise.", section: "Dough" },
      { step: 1, instruction: "Spread.", section: "Filling" },
      { step: 1, instruction: "Bake." },
    ]);
    expect(recipe.steps).toEqual(["Mix.", "Rise.", "Spread.", "Bake."]);
    const page = domain.savedRecipePayloadSchema.safeParse({ recipe, transcript: "", ocrCandidates: [], model: "" });
    expect(page.success).toBe(true);
  });

  it.each([
    [[{ text: "Mix.", section: "Dough" }, { text: "Spread.", section: "Filling" }, { text: " ", section: "Filling" }], "Filling, step 2 is empty."],
    [[{ text: "Mix.", section: "Dough" }, { text: "x".repeat(10_001), section: "Dough" }], "Dough, step 2 is too long (10 000 characters at most)."],
    [[{ text: "Mix.", section: "D".repeat(101) }], "Step 1's section name is too long (100 characters at most)."],
    [["Mix.", "  "], "Step 2 is empty."],
  ])("names the section in a step error (%#)", async (steps, message) => {
    const response = await send(recipeId, { ...VALID, steps });
    expect(await response.json()).toEqual({ error: { code: "INVALID_REQUEST", message } });
  });

  it("names the section in an ingredient error", async () => {
    const response = await send(recipeId, {
      ...VALID,
      ingredients: [
        { name: "flour", quantity: null, unit: null, section: "Dough" },
        { name: "", quantity: null, unit: null, section: "Icing" },
      ],
    });
    expect(await response.json()).toEqual({ error: { code: "INVALID_REQUEST", message: "Icing, ingredient 1 needs a name." } });
  });

  it("refuses a body that is not JSON with 400", async () => {
    expect((await send(recipeId, "{nope")).status).toBe(400);
  });

  it("refuses an edit with no ingredients or no steps as NOT_A_RECIPE (422)", async () => {
    for (const body of [{ ...VALID, ingredients: [] }, { ...VALID, steps: [] }]) {
      const response = await send(recipeId, body);
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ error: { code: "NOT_A_RECIPE" } });
    }
    expect((await read()).title).toBe("Fried Rice");
  });
});

describe("edit form helpers", () => {
  it("loads plain-text and structured ingredients, steps and tips as rows", () => {
    const form = toEditForm({ ...STORED, ingredients: ["2 cups stock", ...STORED.ingredients], servings: "3" });
    expect(form.servings).toBe("3");
    expect(form.prepMinutes).toBe("10");
    expect(form.ingredients.map(({ name, quantity, unit }) => [name, quantity, unit])).toEqual([
      ["stock", "2", "cups"],
      ["rice", "2", "cups"],
      ["salt", "to taste", ""],
    ]);
    expect(form.steps.map((step) => step.text)).toEqual(["Cook rice.", "Fry it."]);
    expect(form.tips.map((tip) => tip.text)).toEqual(["Use cold rice."]);
  });

  it("keeps a row's estimate and wording unless its amount or unit changed", () => {
    const form = toEditForm({
      ...STORED,
      ingredients: [
        { name: "oil", quantity: "1", unit: "tbsp", estimated: true, said: "a glug", notes: "guess" },
        { name: "salt", quantity: "1", unit: "tsp", estimated: true, said: "some", notes: "guess" },
      ],
    });
    form.ingredients[1] = { ...form.ingredients[1], quantity: "2" };
    const [oil, salt] = toEditBody(form).ingredients;
    expect(oil).toMatchObject({ estimated: true, said: "a glug", notes: "guess" });
    expect(salt).toMatchObject({ quantity: "2", estimated: false, said: null, notes: null });
  });
});

// Cover URLs carry ?v=<updatedAt> so a replaced cover is not served from the
// browser's 1-hour cache, and the Explore "card" variant puts that photo on
// top at 4:3 with the title below and the time at the bottom.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RecipeCard from "../apps/web/components/RecipeCard";
import { recipeCoverUrl } from "../apps/web/lib/recipe-cover-url";

const updatedAt = new Date("2026-03-01T10:00:00.000Z");

describe("recipeCoverUrl", () => {
  it("versions the URL by updatedAt, so a change makes a new URL", () => {
    const before = recipeCoverUrl({ id: "r1", coverImageKey: "r1/cover.jpg", updatedAt });
    expect(before).toBe(`/api/recipes/media/r1?v=${updatedAt.getTime()}`);
    const after = recipeCoverUrl({ id: "r1", coverImageKey: "r1/cover-2.png", updatedAt: new Date(updatedAt.getTime() + 1) });
    expect(after).not.toBe(before);
  });

  it("adds a guest access token, and is null without a cover", () => {
    expect(recipeCoverUrl({ id: "r1", coverImageKey: "k", updatedAt: updatedAt.toISOString() }, "tok_123")).toBe(
      `/api/recipes/media/r1?v=${updatedAt.getTime()}&accessToken=tok_123`,
    );
    expect(recipeCoverUrl({ id: "r1", coverImageKey: null, updatedAt })).toBeNull();
  });
});

describe("RecipeCard card variant", () => {
  const recipe = { id: "soup", title: "Creamy One Pot Soup", image: "/api/recipes/media/soup?v=1", totalMinutes: 25 };

  it("shows the 4:3 photo first, then the clamped title, then the time", () => {
    const markup = renderToStaticMarkup(<RecipeCard recipe={recipe} variant="card" />);
    expect(markup).toContain('href="/recipe/soup"');
    expect(markup).toContain("aspect-[4/3]");
    expect(markup).toContain("line-clamp-2");
    const photo = markup.indexOf("<img");
    const title = markup.indexOf("Creamy One Pot Soup</h3>");
    const time = markup.indexOf("25 min");
    expect(photo).toBeGreaterThan(-1);
    expect(photo).toBeLessThan(title);
    expect(title).toBeLessThan(time);
  });

  it("shows dish art instead of a photo when there is no cover", () => {
    const markup = renderToStaticMarkup(<RecipeCard recipe={{ ...recipe, image: null }} variant="card" />);
    expect(markup).not.toContain("<img");
    expect(markup).toContain("<svg");
  });

  it("leaves the feature and compact variants as they were", () => {
    expect(renderToStaticMarkup(<RecipeCard recipe={recipe} />)).toContain("h-[84px] w-[104px]");
    expect(renderToStaticMarkup(<RecipeCard recipe={recipe} variant="compact" />)).toContain("h-14 w-14");
  });
});

// Explore recipe cards carry no source badge or creator credit (the design
// leaves them off); the recipe page's credit card links the creator and the
// original video and drops unsafe links.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OriginalVideoAttribution from "../apps/web/components/OriginalVideoAttribution";
import RecipeCard from "../apps/web/components/RecipeCard";

const tiktok = {
  platform: "tiktok",
  videoUrl: "https://www.tiktok.com/@recipechef/video/123456789",
  creatorUsername: "recipechef",
  creatorName: "Recipe Chef",
  creatorProfileUrl: "https://www.tiktok.com/@recipechef",
};

describe("Explore recipe card", () => {
  it("links to /recipe/:id and shows name and time without a source badge", () => {
    const markup = renderToStaticMarkup(
      <RecipeCard
        recipe={{
          id: "published-recipe",
          title: "Creamy One Pot Soup",
          image: "/soup.jpg",
          totalMinutes: 25,
          sourcePlatform: "tiktok",
        }}
      />,
    );

    expect(markup).toContain('href="/recipe/published-recipe"');
    expect(markup).toContain("Creamy One Pot Soup");
    expect(markup).toContain("25 min");
    expect(markup).not.toContain("TikTok");
  });
});

describe("Recipe page credit", () => {
  it("links the creator profile and the original video in a new tab", () => {
    const markup = renderToStaticMarkup(<OriginalVideoAttribution {...tiktok} />);

    expect(markup).toContain("Transcribed from TikTok");
    expect(markup).toContain('href="https://www.tiktok.com/@recipechef"');
    expect(markup).toContain('href="https://www.tiktok.com/@recipechef/video/123456789"');
    expect(markup).toContain("Original</a>");
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
  });

  it("shows a clear fallback when there is no creator data", () => {
    const markup = renderToStaticMarkup(
      <OriginalVideoAttribution {...tiktok} creatorUsername={null} creatorName={null} creatorProfileUrl={null} />,
    );

    expect(markup).toContain("Original creator unavailable");
    expect(markup).toContain("Original</a>");
  });

  it("drops links that are not on the stated platform", () => {
    const markup = renderToStaticMarkup(
      <OriginalVideoAttribution
        {...tiktok}
        videoUrl="https://evil.example/@recipechef/video/123456789"
        creatorProfileUrl="https://evil.example/@recipechef"
      />,
    );

    expect(markup).not.toContain("evil.example");
    expect(markup).not.toContain("Original</a>");
    expect(markup).toContain("@recipechef");
  });
});

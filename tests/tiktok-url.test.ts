// extractTikTokUrl finds the first TikTok link in shared text: full links,
// short links, /t/ links, links inside a sentence, and nothing for non-TikTok
// text.
import { describe, expect, it } from "vitest";
import {
  extractTikTokUrl,
  extractTikTokUrlFrom,
} from "../apps/web/lib/tiktok-url";

describe("extractTikTokUrl", () => {
  it.each([
    [
      "https://www.tiktok.com/@chef.anna/video/7301234567890123456",
      "https://www.tiktok.com/@chef.anna/video/7301234567890123456",
    ],
    [
      "https://www.tiktok.com/@chef/video/7301234567890123456?is_from_webapp=1&sender_device=pc",
      "https://www.tiktok.com/@chef/video/7301234567890123456?is_from_webapp=1&sender_device=pc",
    ],
    ["https://vm.tiktok.com/ZMabc123/", "https://vm.tiktok.com/ZMabc123/"],
    ["https://vt.tiktok.com/ZSxyz789/", "https://vt.tiktok.com/ZSxyz789/"],
    ["https://www.tiktok.com/t/ZT8abcDEF/", "https://www.tiktok.com/t/ZT8abcDEF/"],
    ["vm.tiktok.com/ZMabc123", "https://vm.tiktok.com/ZMabc123"],
    ["http://m.tiktok.com/@a/video/123", "https://m.tiktok.com/@a/video/123"],
  ])("finds %s", (input, expected) => {
    expect(extractTikTokUrl(input)).toBe(expected);
  });

  it("finds a link embedded in a shared sentence and drops trailing punctuation", () => {
    expect(
      extractTikTokUrl(
        "Check out Anna's pasta! https://vm.tiktok.com/ZMabc123/. #recipe #dinner",
      ),
    ).toBe("https://vm.tiktok.com/ZMabc123/");
    expect(extractTikTokUrl("(see https://www.tiktok.com/@a/video/42)")).toBe(
      "https://www.tiktok.com/@a/video/42",
    );
  });

  it("returns the first of several links", () => {
    expect(
      extractTikTokUrl(
        "first https://vm.tiktok.com/FIRST1/ then https://vm.tiktok.com/SECOND/",
      ),
    ).toBe("https://vm.tiktok.com/FIRST1/");
  });

  it.each([
    [null],
    [""],
    ["no links here"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
    ["https://www.tiktok.com/@chef"],
    ["https://nottiktok.com/@a/video/123"],
    ["https://www.tiktok.com/explore"],
  ])("returns null for %s", (input) => {
    expect(extractTikTokUrl(input)).toBeNull();
  });

  it("checks share-target fields in order", () => {
    expect(
      extractTikTokUrlFrom(null, "Look https://vm.tiktok.com/ZMtext1/", "title"),
    ).toBe("https://vm.tiktok.com/ZMtext1/");
    expect(extractTikTokUrlFrom(undefined, "nothing", "")).toBeNull();
  });
});

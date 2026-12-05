// Finds a TikTok video link inside arbitrary shared text, e.g. the sentence the
// TikTok app puts on the clipboard or hands to the share sheet ("Check out
// this video! https://vm.tiktok.com/ZMabc123/ #recipe").

// Full links (tiktok.com/@user/video/123, tiktok.com/video/123), short links
// (vm./vt.tiktok.com/CODE) and /t/CODE links, with or without https:// and an
// optional www./m. prefix. The lookbehind stops "nottiktok.com" from matching.
const TIKTOK_LINK =
  /(?<![\w.-])(?:https?:\/\/)?(?:(?:www|m)\.)?(?:tiktok\.com\/(?:(?:@[\w.-]+\/)?video\/\d+|t\/[\w-]+)|(?:vm|vt)\.tiktok\.com\/[\w-]+)[^\s<>"']*/i;

// Punctuation a sentence may glue onto the end of a link.
const TRAILING_PUNCTUATION = /[).,!?;:'"\]]+$/;

// Returns the first TikTok link in `input` as an https URL, or null if there
// is none. Accepts null/undefined so callers can pass raw query params.
export function extractTikTokUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  const match = TIKTOK_LINK.exec(input);
  if (!match) return null;
  const link = match[0].replace(TRAILING_PUNCTUATION, "");
  return /^https?:\/\//i.test(link)
    ? link.replace(/^http:\/\//i, "https://")
    : `https://${link}`;
}

// Checks each value in order (e.g. the shared url, then text, then title) and
// returns the first TikTok link found.
export function extractTikTokUrlFrom(
  ...inputs: Array<string | null | undefined>
): string | null {
  for (const input of inputs) {
    const link = extractTikTokUrl(input);
    if (link) return link;
  }
  return null;
}

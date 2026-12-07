// Credit card on recipe pages: "Transcribed from TikTok", the @creator
// (linking to their profile), and an "Original" button that opens the video
// in a new tab. The video is never re-hosted. Links are shown only after
// checking they point to the expected platform, so stored data cannot inject
// arbitrary links.
import { LinkIcon, PlayIcon } from "./icons";

import { parseVideoUrl, VIDEO_PLATFORM_HOSTS } from "@project/domain/video-url";

type VideoPlatform = "tiktok" | "youtube" | "instagram";

type OriginalVideoAttributionProps = {
  platform: string | null;
  videoUrl: string | null;
  creatorUsername: string | null;
  creatorName: string | null;
  creatorProfileUrl: string | null;
};

// Display names for each platform.
const PLATFORM_NAMES: Record<VideoPlatform, string> = {
  tiktok: "TikTok",
  youtube: "YouTube",
  instagram: "Instagram",
};

// True for tiktok, youtube or instagram.
function isSupportedPlatform(value: string | null): value is VideoPlatform {
  return value === "tiktok" || value === "youtube" || value === "instagram";
}

// True when the video URL is a real https video link on the stated platform.
function isSafeSourceUrl(value: string | null, platform: VideoPlatform): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    const parsed = parseVideoUrl(value);
    return (
      parsed !== null &&
      !parsed.requiresResolution &&
      parsed.platform === platform &&
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (VIDEO_PLATFORM_HOSTS[platform] as readonly string[]).includes(url.hostname)
    );
  } catch {
    return false;
  }
}

// Returns the creator profile URL only if it is a plain https profile page on
// the stated platform.
function safeProfileUrl(
  value: string | null,
  platform: VideoPlatform,
): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !(VIDEO_PLATFORM_HOSTS[platform] as readonly string[]).includes(url.hostname)
  ) {
    return null;
  }
  const validPath =
    platform === "tiktok"
      ? /^\/@[A-Za-z0-9._-]+\/?$/.test(url.pathname)
      : platform === "instagram"
        ? /^\/[A-Za-z0-9._]+\/?$/.test(url.pathname)
        : /^\/(?:@[A-Za-z0-9._-]+|channel\/[A-Za-z0-9_-]+|c\/[A-Za-z0-9._-]+|user\/[A-Za-z0-9._-]+)\/?$/.test(
            url.pathname,
          );
  return validPath && !url.search && !url.hash ? url.toString() : null;
}

// Renders the credit, or nothing when there is no valid source.
export default function OriginalVideoAttribution({
  platform,
  videoUrl,
  creatorUsername,
  creatorName,
  creatorProfileUrl,
}: OriginalVideoAttributionProps) {
  if (!isSupportedPlatform(platform)) return null;
  const sourceLink = isSafeSourceUrl(videoUrl, platform) ? videoUrl : null;
  const profileLink = safeProfileUrl(creatorProfileUrl, platform);
  const creatorLabel = creatorUsername
    ? `@${creatorUsername.replace(/^@/, "")}`
    : creatorName || "Original creator unavailable";
  const platformName = PLATFORM_NAMES[platform];

  return (
    <section
      aria-label="Original video"
      className="flex items-center gap-3 rounded-[22px] border-[1.5px] border-line bg-paper px-4 py-3.5"
    >
      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-white">
        <PlayIcon width={16} height={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-base font-bold leading-tight text-ink">Transcribed from {platformName}</p>
        <p className={profileLink ? "text-sm text-ink-soft" : "truncate text-sm text-ink-soft"}>
          <span className="sr-only">Original video by </span>
          {profileLink ? (
            // Padding with matching negative margin gives a 44px tap target
            // without changing the card's height.
            <a
              href={profileLink}
              target="_blank"
              rel="noopener noreferrer"
              className="-my-[13px] block truncate py-[13px] underline-offset-2 hover:underline"
            >
              {creatorLabel}
            </a>
          ) : (
            creatorLabel
          )}
        </p>
      </div>
      {sourceLink && (
        <a
          href={sourceLink}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Original video on ${platformName} (opens in a new tab)`}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border-[1.5px] border-brand px-4 text-base font-bold text-brand hover:bg-sage-soft"
        >
          <LinkIcon width={15} height={15} />
          Original
        </a>
      )}
    </section>
  );
}

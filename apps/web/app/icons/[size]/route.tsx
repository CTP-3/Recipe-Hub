// App icons as PNGs, drawn at request time with next/og (no image files to
// keep in sync): /icons/180 (Apple touch icon), /icons/192, /icons/512, and
// /icons/maskable-512 (extra padding so Android's mask never clips the bowl).
// Anything else is 404.
import { ImageResponse } from "next/og";

const SIZES: Record<string, { size: number; inset: number }> = {
  "180": { size: 180, inset: 0.16 },
  "192": { size: 192, inset: 0.16 },
  "512": { size: 512, inset: 0.16 },
  "maskable-512": { size: 512, inset: 0.28 },
};

// A cream bowl with a sprig on an emerald square.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const spec = SIZES[(await params).size];
  if (!spec) return new Response("Not found", { status: 404 });
  const { size, inset } = spec;
  const art = Math.round(size * (1 - inset * 2));

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0B6B3A",
        }}
      >
        <svg width={art} height={art} viewBox="0 0 100 100" fill="none">
          <path d="M44 30c-3-9 5-14 10-17M54 13c-1 7 3 11 8 12M47 23c-7-1-11 3-12 7" stroke="#9CAF88" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="50" cy="44" rx="38" ry="7" fill="#C4693D" />
          <path d="M10 44h80a40 34 0 0 1-80 0z" fill="#F7F5EC" />
          <path d="M36 84h28" stroke="#F7F5EC" strokeWidth="6" strokeLinecap="round" />
        </svg>
      </div>
    ),
    {
      width: size,
      height: size,
      headers: { "Cache-Control": "public, max-age=86400, immutable" },
    },
  );
}

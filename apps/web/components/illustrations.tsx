// Original illustrations for Recipe Hub. All are decorative (aria-hidden).
// The dish art is the design's SVGs, used verbatim.

type ArtProps = { className?: string };

// Empty shopping list: a line-drawn basket on a pale sage circle.
export function BasketIllustration({ className = "h-32 w-32" }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 160" className={className} aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="80" cy="84" r="62" fill="#DDE5D0" />
      <path d="M50 70 70 38M110 70 90 38" stroke="#9CAF88" strokeWidth="5" />
      <path d="M30 70h100" stroke="#17372A" strokeWidth="5" />
      <path d="m37 70 9 42a8 8 0 0 0 8 6h52a8 8 0 0 0 8-6l9-42" stroke="#0B6B3A" strokeWidth="5" />
      <path d="M66 84v20M80 84v20M94 84v20" stroke="#9CAF88" strokeWidth="4" />
    </svg>
  );
}

// A cooking pot with steam, for empty states.
export function PotIllustration({ className = "h-32 w-32" }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 160" className={className} aria-hidden="true" fill="none">
      <circle cx="80" cy="86" r="62" fill="#E4EAD9" />
      <path d="M60 40c-6 8 6 12 0 20M80 34c-6 8 6 12 0 20M100 40c-6 8 6 12 0 20" stroke="#9CAF88" strokeWidth="4" strokeLinecap="round" />
      <path d="M34 78h92v30a22 22 0 0 1-22 22H56a22 22 0 0 1-22-22z" fill="#0B6B3A" />
      <path d="M28 78h104" stroke="#1F3D2B" strokeWidth="6" strokeLinecap="round" />
      <path d="M34 92H22M126 92h12" stroke="#1F3D2B" strokeWidth="6" strokeLinecap="round" />
      <circle cx="80" cy="70" r="6" fill="#C4693D" />
    </svg>
  );
}

// White bean stew in a green bowl (viewBox 100x80).
export function StewBowl({ className = "h-full w-full" }: ArtProps) {
  return (
    <svg viewBox="0 0 100 80" className={className} aria-hidden="true">
      <path d="M10 36C10 62 28 74 50 74C72 74 90 62 90 36Z" fill="#0B6B3A" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><ellipse cx="50" cy="36" rx="40" ry="12" fill="#EBD9A4" stroke="#17372A" strokeWidth="2.5"/><ellipse cx="38" cy="35" rx="6" ry="3.5" fill="#FBF4DE" stroke="#17372A" strokeWidth="1.5"/><ellipse cx="57" cy="38" rx="6" ry="3.5" fill="#FBF4DE" stroke="#17372A" strokeWidth="1.5"/><ellipse cx="68" cy="33" rx="5" ry="3" fill="#FBF4DE" stroke="#17372A" strokeWidth="1.5"/><circle cx="47" cy="32" r="4" fill="#C4442D" stroke="#17372A" strokeWidth="1.5"/><path d="M30 28C24 20 28 12 36 12C38 20 36 26 30 28Z" fill="#9CAF88" stroke="#17372A" strokeWidth="2" strokeLinejoin="round"/><path d="M62 24C60 16 66 10 74 12C74 20 70 24 62 24Z" fill="#9CAF88" stroke="#17372A" strokeWidth="2" strokeLinejoin="round"/>
    </svg>
  );
}

// Two stuffed peppers on a plate (viewBox 100x80).
export function PeppersPlate({ className = "h-full w-full" }: ArtProps) {
  return (
    <svg viewBox="0 0 100 80" className={className} aria-hidden="true">
      <ellipse cx="50" cy="62" rx="44" ry="12" fill="#F7F3E8" stroke="#17372A" strokeWidth="2.5"/><path d="M22 30C12 34 12 54 22 60C28 63 36 63 40 60C48 54 48 34 38 30C34 28 26 28 22 30Z" fill="#7FA866" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><path d="M30 28C30 22 32 19 36 17" fill="none" stroke="#17372A" strokeWidth="2.5" strokeLinecap="round"/><g transform="translate(34 4)"><path d="M22 30C12 34 12 54 22 60C28 63 36 63 40 60C48 54 48 34 38 30C34 28 26 28 22 30Z" fill="#D9824F" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><ellipse cx="30" cy="31" rx="8" ry="3.5" fill="#FBF4DE" stroke="#17372A" strokeWidth="1.8"/></g>
    </svg>
  );
}

// A rice bowl with steam (viewBox 100x80).
export function RiceBowl({ className = "h-full w-full" }: ArtProps) {
  return (
    <svg viewBox="0 0 100 80" className={className} aria-hidden="true">
      <path d="M12 40C12 64 30 74 50 74C70 74 88 64 88 40Z" fill="#C4693D" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><path d="M18 40C18 22 32 14 50 14C68 14 82 22 82 40Z" fill="#FBF4DE" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><path d="M38 28C34 22 36 16 42 14M56 26C54 20 58 15 64 15" fill="none" stroke="#9CAF88" strokeWidth="3" strokeLinecap="round"/><ellipse cx="50" cy="40" rx="38" ry="5" fill="#9CAF88" stroke="#17372A" strokeWidth="2.5"/>
    </svg>
  );
}

// Chef's hat with a play badge, for the Explore banner (viewBox 92x84).
export function ChefHatBanner({ className = "h-[84px] w-[92px]" }: ArtProps) {
  return (
    <svg viewBox="0 0 92 84" className={className} aria-hidden="true">
      <circle cx="46" cy="44" r="38" fill="#17372A" opacity="0.35"/><circle cx="30" cy="30" r="14" fill="#F7F3E8"/><circle cx="46" cy="24" r="17" fill="#F7F3E8"/><circle cx="62" cy="30" r="14" fill="#F7F3E8"/><rect x="24" y="38" width="44" height="22" rx="4" fill="#F7F3E8"/><rect x="24" y="52" width="44" height="4" fill="#9CAF88"/><circle cx="72" cy="66" r="13" fill="#C4693D"/><path d="M68.5 59.5v13l11-6.5z" fill="#F7F3E8"/>
    </svg>
  );
}

// Dish art cycled for recipes that have no photo, with the tile
// colour each one sits on in the design.
export const DISH_ART = [
  { Art: StewBowl, tint: "bg-sage-soft" },
  { Art: PeppersPlate, tint: "bg-tint-rose" },
  { Art: RiceBowl, tint: "bg-tint-sky" },
] as const;

// "Not a recipe": a video camera with a question mark on a blush circle.
export function VideoQuestionIllustration({ className = "h-36 w-36" }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 160" className={className} aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="80" cy="80" r="72" fill="#F3D6CE" />
      <rect x="36" y="52" width="58" height="56" rx="10" fill="#FFFDF6" stroke="#17372A" strokeWidth="5" />
      <path d="m94 72 26-15v46L94 88" fill="#FFFDF6" stroke="#17372A" strokeWidth="5" />
      <path d="M56 72a9 9 0 1 1 13 8c-3 2-4 4-4 7" stroke="#17372A" strokeWidth="5" />
      <circle cx="65" cy="97" r="3" fill="#17372A" />
    </svg>
  );
}

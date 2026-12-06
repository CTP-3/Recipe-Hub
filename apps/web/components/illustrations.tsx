// Original illustrations for Recipe Hub. All are decorative (aria-hidden).
// The dish art and ingredient icons are the design's SVGs, used verbatim.

type ArtProps = { className?: string };

// A cooking pot with steam, for empty states.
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

// Ingredient icons (viewBox 64x64).
export function IconPepper({ className = "h-11 w-11" }: ArtProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path d="M16 22C8 26 8 46 16 52C21 56 29 56 33 52C41 46 41 26 33 22C29 20 21 20 16 22Z" fill="#7FA866" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><path d="M24 20C24 14 26 11 30 9" fill="none" stroke="#17372A" strokeWidth="2.5" strokeLinecap="round"/><path d="M18 30C17 36 18 42 20 46" fill="none" stroke="#B9D4A4" strokeWidth="2.5" strokeLinecap="round"/>
    </svg>
  );
}

export function IconOliveOil({ className = "h-11 w-11" }: ArtProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect x="27" y="6" width="10" height="8" rx="2" fill="#17372A"/><path d="M28 14H36V22C42 26 44 30 44 36V54Q44 58 40 58H24Q20 58 20 54V36C20 30 22 26 28 22Z" fill="#B9C98F" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><rect x="24" y="36" width="16" height="12" rx="2" fill="#FBF4DE" stroke="#17372A" strokeWidth="1.8"/>
    </svg>
  );
}

export function IconGarlic({ className = "h-11 w-11" }: ArtProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path d="M32 12C26 20 14 26 14 40C14 52 22 58 32 58C42 58 50 52 50 40C50 26 38 20 32 12Z" fill="#FBF4DE" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><path d="M32 16C27 30 27 46 32 58M32 16C37 30 37 46 32 58" fill="none" stroke="#17372A" strokeWidth="2" strokeLinecap="round"/><path d="M32 12V6" fill="none" stroke="#17372A" strokeWidth="2.5" strokeLinecap="round"/>
    </svg>
  );
}

export function IconRice({ className = "h-11 w-11" }: ArtProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <path d="M8 34C8 50 20 58 32 58C44 58 56 50 56 34Z" fill="#F7F3E8" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><path d="M12 34C12 22 22 16 32 16C42 16 52 22 52 34Z" fill="#FBF4DE" stroke="#17372A" strokeWidth="2.5" strokeLinejoin="round"/><path d="M24 26C22 22 24 18 28 17M38 25C37 21 40 18 44 18" fill="none" stroke="#9CAF88" strokeWidth="2.5" strokeLinecap="round"/>
    </svg>
  );
}

// Dish art cycled for recipes and boards that have no photo, with the tile
// colour each one sits on in the design.
export const DISH_ART = [
  { Art: StewBowl, tint: "bg-sage-soft" },
  { Art: PeppersPlate, tint: "bg-tint-rose" },
  { Art: RiceBowl, tint: "bg-tint-sky" },
] as const;

// Picks an ingredient icon by name (pepper, oil, garlic/onion, rice/grain);
// other ingredients cycle through the four by position.
const INGREDIENT_ICONS = [IconPepper, IconOliveOil, IconGarlic, IconRice];
export function ingredientIcon(name: string, index: number) {
  const text = name.toLowerCase();
  if (/pepper|chil|capsicum|paprika|jalape/.test(text)) return IconPepper;
  if (/\boil\b|vinegar|sauce|syrup|honey|wine|stock|broth|milk|cream/.test(text)) return IconOliveOil;
  if (/garlic|onion|shallot|leek|ginger/.test(text)) return IconGarlic;
  if (/rice|grain|quinoa|oat|pasta|noodle|flour|couscous|bean/.test(text)) return IconRice;
  return INGREDIENT_ICONS[index % INGREDIENT_ICONS.length];
}

// The eight cookbook icons, keyed the way the database stores them, in
// picker order (4x2). "book" is the default. Labels are what the picker and
// screen readers show.
import type { ComponentType, SVGProps } from "react";
import { BookIcon, CakeIcon, ClockIcon, FlameIcon, HeartIcon, LeafIcon, SoupIcon, UtensilsIcon } from "../icons";

export type CookbookIconKey = "book" | "utensils" | "soup" | "leaf" | "cake" | "flame" | "quick" | "heart";

export const COOKBOOK_ICON_OPTIONS: Array<{
  key: CookbookIconKey;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}> = [
  { key: "book", label: "Book", Icon: BookIcon },
  { key: "utensils", label: "Dishes", Icon: UtensilsIcon },
  { key: "soup", label: "Soups", Icon: SoupIcon },
  { key: "leaf", label: "Veggie", Icon: LeafIcon },
  { key: "cake", label: "Dessert", Icon: CakeIcon },
  { key: "flame", label: "Spicy", Icon: FlameIcon },
  { key: "quick", label: "Quick", Icon: ClockIcon },
  { key: "heart", label: "Favorites", Icon: HeartIcon },
];

// The icon component for a stored key (unknown keys show the book).
export function cookbookIconFor(key: string | null | undefined) {
  return (COOKBOOK_ICON_OPTIONS.find((option) => option.key === key) ?? COOKBOOK_ICON_OPTIONS[0]).Icon;
}

// Cookbook card backgrounds, cycled by position: blush, mint, sand, sky.
export const COOKBOOK_TINTS = ["bg-tint-rose", "bg-tint-mint", "bg-tint-sand", "bg-tint-sky"] as const;

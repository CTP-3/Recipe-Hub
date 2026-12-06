// The 16 cookbook icons, keyed the way the database stores them, in picker
// order (4x4). "book" is the default. Labels are not shown; they are the
// tiles' accessible names.
import type { ComponentType, SVGProps } from "react";
import type { CookbookIcon } from "@project/domain";
import {
  AppleIcon, BookIcon, BreadIcon, CakeIcon, CarrotIcon, ClockIcon, CoffeeIcon, EggIcon, FishIcon, FlameIcon,
  HeartIcon, LeafIcon, PancakesIcon, PizzaIcon, SoupIcon, UtensilsIcon,
} from "../icons";

export type CookbookIconKey = CookbookIcon;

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
  { key: "pancakes", label: "Pancakes", Icon: PancakesIcon },
  { key: "apple", label: "Apple", Icon: AppleIcon },
  { key: "carrot", label: "Carrot", Icon: CarrotIcon },
  { key: "bread", label: "Bread", Icon: BreadIcon },
  { key: "fish", label: "Fish", Icon: FishIcon },
  { key: "egg", label: "Egg", Icon: EggIcon },
  { key: "pizza", label: "Pizza", Icon: PizzaIcon },
  { key: "coffee", label: "Coffee", Icon: CoffeeIcon },
];

// The icon component for a stored key (unknown keys show the book).
export function cookbookIconFor(key: string | null | undefined) {
  return (COOKBOOK_ICON_OPTIONS.find((option) => option.key === key) ?? COOKBOOK_ICON_OPTIONS[0]).Icon;
}

// Cookbook card backgrounds, cycled by position: blush, mint, sand, sky.
export const COOKBOOK_TINTS = ["bg-tint-rose", "bg-tint-mint", "bg-tint-sand", "bg-tint-sky"] as const;

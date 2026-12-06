// Aisle headings for the shopping list. Edit KEYWORDS to change where an
// ingredient is filed: the first aisle with a keyword found in the name
// (as a whole word or word start, case-insensitive) wins; nothing matches ->
// "Other".
export const AISLES = ["Produce", "Meat & Fish", "Dairy", "Pantry", "Other"] as const;
export type Aisle = (typeof AISLES)[number];

const KEYWORDS: Record<Exclude<Aisle, "Other">, string[]> = {
  "Meat & Fish": [
    "beef", "steak", "mince", "pork", "bacon", "ham", "sausage", "chorizo", "lamb", "chicken", "turkey",
    "duck", "fish", "salmon", "tuna", "cod", "haddock", "prawn", "shrimp", "crab", "lobster", "mussel",
    "clam", "scallop", "anchov", "sardine", "squid",
  ],
  Dairy: [
    "milk", "butter", "cream", "cheese", "cheddar", "mozzarella", "parmesan", "feta", "ricotta",
    "yogurt", "yoghurt", "egg", "creme fraiche", "crème fraîche", "ghee",
  ],
  Produce: [
    "apple", "avocado", "banana", "basil", "bay lea", "bean sprout", "berr", "broccoli", "cabbage", "carrot",
    "cauliflower", "celery", "chilli", "chili", "chive", "cilantro", "coriander", "courgette", "cucumber",
    "dill", "eggplant", "aubergine", "garlic", "ginger", "herb", "kale", "leek", "lemon", "lettuce", "lime",
    "mango", "mint", "mushroom", "onion", "orange", "parsley", "pea", "pepper", "potato", "rosemary",
    "scallion", "shallot", "spinach", "spring onion", "squash", "sweet potato", "thyme", "tomato", "zucchini",
  ],
  Pantry: [
    "flour", "sugar", "salt", "oil", "vinegar", "rice", "pasta", "noodle", "spaghetti", "bread", "stock",
    "broth", "sauce", "paste", "puree", "purée", "honey", "syrup", "spice", "cumin", "paprika", "cinnamon",
    "oregano", "turmeric", "curry", "bean", "lentil", "chickpea", "oat", "nut", "almond", "peanut",
    "sesame", "seed", "yeast", "baking", "cocoa", "chocolate", "wine", "mustard", "ketchup", "mayo",
    "soy", "tortilla", "coconut", "cornstarch", "breadcrumb", "panko", "tinned",
  ],
};

// Phrases checked before the lists above, for names that contain another
// aisle's keyword ("chicken stock", "eggplant", "peanut butter").
const FIRST: Array<[string, Aisle]> = [
  ["stock", "Pantry"], ["broth", "Pantry"], ["bouillon", "Pantry"], ["sauce", "Pantry"], ["powder", "Pantry"],
  ["paste", "Pantry"], ["black pepper", "Pantry"], ["pepper flake", "Pantry"], ["peanut", "Pantry"],
  ["coconut milk", "Pantry"], ["coconut cream", "Pantry"], ["butter bean", "Pantry"], ["egg noodle", "Pantry"],
  ["eggplant", "Produce"], ["butternut", "Produce"],
];

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const matches = (name: string, keyword: string) => new RegExp(`(^|[^\\p{L}])${escape(keyword.trim())}`, "iu").test(name);

// The aisle for an ingredient name.
export function aisleFor(name: string): Aisle {
  const first = FIRST.find(([keyword]) => matches(name, keyword));
  if (first) return first[1];
  for (const aisle of ["Meat & Fish", "Dairy", "Produce", "Pantry"] as const) {
    if (KEYWORDS[aisle].some((keyword) => matches(name, keyword))) return aisle;
  }
  return "Other";
}

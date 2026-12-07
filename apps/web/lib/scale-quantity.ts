// Scales ingredient amounts for the servings stepper. Only the leading amount
// is scaled ("1 1/2 cups" -> "3 cups"; "2-3 cloves" -> "4-6 cloves"); text
// without a leading number ("a pinch", "to taste") is left alone.

const UNICODE_FRACTIONS: Record<string, number> = {
  "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125,
};

// One amount: "1 1/2", "1½", "½", "3/4", "1.5" or "2".
const AMOUNT = String.raw`(?:\d+(?:\.\d+)?\s*[¼½¾⅓⅔⅛]|\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?|[¼½¾⅓⅔⅛])`;
// A leading amount or range ("2-3", "2 to 3"), followed by the rest of the text.
const LEADING = new RegExp(String.raw`^\s*(${AMOUNT})(?:\s*(-|–|to)\s*(${AMOUNT}))?(.*)$`, "s");

// Parses one amount token into a number.
export function parseAmount(token: string): number | null {
  const text = token.trim();
  const unicode = text.match(/^(\d+(?:\.\d+)?)?\s*([¼½¾⅓⅔⅛])$/);
  if (unicode) return Number(unicode[1] ?? 0) + UNICODE_FRACTIONS[unicode[2]];
  const mixed = text.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[3]) ? Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]) : null;
  const fraction = text.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[2]) ? Number(fraction[1]) / Number(fraction[2]) : null;
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : null;
}

// Formats a number the way a recipe would: whole numbers plus a common
// fraction (1/4, 1/3, 1/2, 2/3, 3/4) when close, otherwise up to 2 decimals.
export function formatAmount(value: number): string {
  const whole = Math.floor(value + 1e-9);
  const rest = value - whole;
  const fractions: Array<[number, string]> = [
    [0, ""], [0.25, "1/4"], [1 / 3, "1/3"], [0.5, "1/2"], [2 / 3, "2/3"], [0.75, "3/4"], [1, ""],
  ];
  for (const [amount, label] of fractions) {
    if (Math.abs(rest - amount) < 0.02) {
      const base = amount === 1 ? whole + 1 : whole;
      if (!label) return String(base);
      return base ? `${base} ${label}` : label;
    }
  }
  return String(Math.round(value * 100) / 100);
}

// Multiplies the leading amount of a quantity by `factor`. Numbers stay
// numbers; strings keep their trailing text. Factor 1 returns the input as is.
export function scaleQuantity<T extends string | number | null | undefined>(
  quantity: T,
  factor: number,
): T | string {
  if (factor === 1 || quantity === null || quantity === undefined) return quantity;
  if (typeof quantity === "number") return formatAmount(quantity * factor);
  const match = LEADING.exec(quantity);
  if (!match) return quantity;
  const [, first, separator, second, rest] = match;
  const low = parseAmount(first);
  if (low === null) return quantity;
  const high = second ? parseAmount(second) : null;
  const scaled =
    high !== null && separator
      ? `${formatAmount(low * factor)}${separator === "to" ? " to " : "-"}${formatAmount(high * factor)}`
      : formatAmount(low * factor);
  return `${scaled}${rest}`;
}

// The leading amount of a quantity as one number and the text after it:
// "1 1/2 cups" -> { amount: 1.5, rest: " cups" }. A range ("2-3 cloves")
// gives its upper end. Null when the text does not start with an amount.
export function splitLeadingAmount(quantity: string): { amount: number; rest: string } | null {
  const match = LEADING.exec(quantity);
  if (!match) return null;
  const [, first, separator, second, rest] = match;
  const low = parseAmount(first);
  const high = second && separator ? parseAmount(second) : null;
  const amount = high ?? low;
  return amount === null || amount <= 0 ? null : { amount, rest };
}

// The number of servings a recipe states ("4", "4-6 servings", 4), or null
// when it is missing or not a number.
export function baseServings(servings: string | number | null | undefined): number | null {
  if (typeof servings === "number") return servings > 0 ? servings : null;
  const match = servings?.match(/\d+/);
  const value = match ? Number(match[0]) : 0;
  return value > 0 ? value : null;
}

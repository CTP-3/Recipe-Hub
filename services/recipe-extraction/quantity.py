"""The one quantity parser, mirrored from apps/web/lib/parse-quantity.ts.
Both are tested against tests/fixtures/quantity-cases.json at the repo root.

"2 tbsp", "1 1/2 cups", "800g", "2-3 cloves", "2 large" ->
ParsedQuantity(amount, unit, size). Units: g, kg, oz, lb, ml, l, tsp, tbsp,
cup, fl_oz, or "count" for things counted by the piece (the singular word is
kept as `size`). Text without a leading number gives None.
"""

from __future__ import annotations

import re
from typing import NamedTuple, Optional, Union


class ParsedQuantity(NamedTuple):
    amount: float
    unit: str
    size: Optional[str]


UNIT_WORDS = {
    "g": "g", "gr": "g", "gram": "g", "grams": "g", "gramme": "g", "grammes": "g",
    "kg": "kg", "kgs": "kg", "kilo": "kg", "kilos": "kg", "kilogram": "kg", "kilograms": "kg",
    "oz": "oz", "ounce": "oz", "ounces": "oz",
    "lb": "lb", "lbs": "lb", "pound": "lb", "pounds": "lb",
    "ml": "ml", "milliliter": "ml", "milliliters": "ml", "millilitre": "ml", "millilitres": "ml",
    "l": "l", "liter": "l", "liters": "l", "litre": "l", "litres": "l",
    "tsp": "tsp", "tsps": "tsp", "teaspoon": "tsp", "teaspoons": "tsp",
    "tbsp": "tbsp", "tbsps": "tbsp", "tbs": "tbsp", "tbl": "tbsp", "tablespoon": "tbsp", "tablespoons": "tbsp",
    "cup": "cup", "cups": "cup",
    "floz": "fl_oz", "fl oz": "fl_oz", "fluid ounce": "fl_oz", "fluid ounces": "fl_oz", "fl_oz": "fl_oz",
    "count": "count", "ct": "count",
}

UNICODE_FRACTIONS = {
    "½": 0.5, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 0.25, "¾": 0.75, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875,
}

_NUM = r"\d+\s+\d+/\d+|\d+/\d+|\d+(?:\.\d+)?"
_LEAD = re.compile(rf"^({_NUM})(?:\s*(?:-|–|to)\s*({_NUM}))?")
_FLUID = re.compile(r"^(fluid ounces?|fl\.?\s?oz\.?)(?![a-z])", re.IGNORECASE)


def _number(text: str) -> Optional[float]:
    match = re.fullmatch(r"(\d+(?:\.\d+)?)(?:\s+(\d+)/(\d+))?|(\d+)/(\d+)", text)
    if not match:
        return None
    if match.group(4):
        return int(match.group(4)) / int(match.group(5)) if int(match.group(5)) else None
    whole = float(match.group(1))
    if match.group(2) and int(match.group(3)):
        return whole + int(match.group(2)) / int(match.group(3))
    return whole


def _singular(word: str) -> str:
    lower = word.lower()
    if re.search(r"(ch|sh|ss|x)es$", lower):
        return lower[:-2]
    return lower[:-1] if lower.endswith("s") and not lower.endswith("ss") else lower


def normalize_unit(word: Optional[str]) -> Optional[str]:
    """A unit word or phrase (any case, trailing dot allowed), or None."""
    if not word:
        return None
    key = re.sub(r"\s+", " ", word.lower().replace(".", "")).strip()
    if key in UNIT_WORDS:
        return UNIT_WORDS[key]
    return "tbsp" if word.strip() == "T" else None


def parse_quantity(text: Union[str, int, float, None]) -> Optional[ParsedQuantity]:
    if isinstance(text, bool) or text is None:
        return None
    if isinstance(text, (int, float)):
        return ParsedQuantity(float(text), "count", None) if text > 0 else None
    if not isinstance(text, str):
        return None
    clean = re.sub(
        r"(\d)?\s*([½⅓⅔¼¾⅛⅜⅝⅞])",
        lambda m: " " + _fmt(float(m.group(1) or 0) + UNICODE_FRACTIONS[m.group(2)]),
        text,
    )
    clean = re.sub(r"\([^)]*\)", " ", clean)
    clean = re.sub(r"\s+", " ", clean).strip()
    lead = _LEAD.match(clean)
    if not lead:
        return None
    low = _number(lead.group(1))
    high = _number(lead.group(2)) if lead.group(2) else None
    amount = (low + high) / 2 if low is not None and high is not None else low
    if amount is None or amount <= 0:
        return None

    rest = clean[lead.end():].strip()
    if not rest:
        return ParsedQuantity(amount, "count", None)
    if _FLUID.match(rest):
        return ParsedQuantity(amount, "fl_oz", None)
    word_match = re.match(r"^[A-Za-z_]+\.?", rest)
    word = word_match.group(0) if word_match else ""
    unit = normalize_unit(word)
    if unit:
        return ParsedQuantity(amount, unit, None)
    return ParsedQuantity(amount, "count", _singular(word.rstrip(".")) if word else None)


def _fmt(value: float) -> str:
    return str(int(value)) if value == int(value) else repr(value)


def split_quantity_unit(quantity, unit):
    """For storage: a numeric quantity and a separate unit when the text can be
    read ("2 tbsp" -> 2, "tbsp"; "2 large" -> 2, "large"; "3" + "cloves" ->
    3, "cloves"). Anything unreadable ("to taste") is returned unchanged."""
    parsed = parse_quantity(quantity)
    if parsed is None:
        return quantity, unit
    amount = int(parsed.amount) if parsed.amount == int(parsed.amount) else round(parsed.amount, 4)
    if parsed.unit != "count":
        return amount, parsed.unit
    field_unit = normalize_unit(unit)
    if field_unit and field_unit != "count":
        return amount, field_unit
    if parsed.size:
        return amount, parsed.size
    # A bare number: keep a descriptive unit word ("cloves"), drop "count".
    return amount, (None if field_unit == "count" else unit)

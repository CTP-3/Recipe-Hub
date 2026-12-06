"""USDA FoodData Central client used by the Recipe Hub extraction service."""

from __future__ import annotations

import os
import re
import time
import unicodedata
from typing import Any

import requests

BASE_URL = "https://api.nal.usda.gov/fdc/v1"
SEARCH_DATA_TYPES = ["Foundation", "SR Legacy", "Survey (FNDDS)", "Branded"]
PER_100G_DATA_TYPES = {"Foundation", "SR Legacy", "Survey (FNDDS)"}


# The key goes in the X-Api-Key header (accepted by api.data.gov), never the
# URL: request URLs appear in error messages and logs.
def _api_key() -> str:
    key = os.getenv("USDA_API_KEY")
    if not key:
        raise RuntimeError("USDA_API_KEY is not configured")
    return key


# Characters allowed in an ingredient name sent to USDA: letters (any
# language), digits, spaces and light punctuation. Everything else is dropped.
_DISALLOWED = re.compile(r"[^\w\s\-',&()/%.]", re.UNICODE)


def clean_ingredient_name(raw: str) -> str | None:
    """Sanitize ingredient text before it is sent to USDA.

    Normalizes Unicode, removes control characters and disallowed symbols,
    collapses whitespace, and requires 2-160 characters including a letter.
    Returns None when nothing usable remains.
    """
    text = unicodedata.normalize("NFKC", raw)
    text = "".join(ch for ch in text if unicodedata.category(ch)[0] != "C")
    text = _DISALLOWED.sub(" ", text)
    text = re.sub(r"\s+", " ", text).strip()
    if not 2 <= len(text) <= 160 or not any(ch.isalpha() for ch in text):
        return None
    return text


# Enough candidates for the web app to score and choose from.
SEARCH_PAGE_SIZE = 25


def search_ingredient(
    ingredient_name: str, data_types: list[str] | None = None
) -> list[dict[str, Any]]:
    """Return lightweight USDA candidates for an ingredient search, limited to
    `data_types` (default: all of SEARCH_DATA_TYPES). Asking for generic
    types alone keeps Branded results from crowding them out."""
    response = requests.post(
        f"{BASE_URL}/foods/search",
        headers={"X-Api-Key": _api_key()},
        json={
            "query": ingredient_name,
            "pageSize": SEARCH_PAGE_SIZE,
            "dataType": [t for t in SEARCH_DATA_TYPES if t in (data_types or SEARCH_DATA_TYPES)],
        },
        timeout=30,
    )
    response.raise_for_status()

    payload = response.json()
    if not isinstance(payload, dict):
        raise ValueError("USDA returned an invalid search response")
    foods = payload.get("foods", [])
    if not isinstance(foods, list):
        raise ValueError("USDA returned an invalid foods collection")
    return [
        {
            "fdcId": food["fdcId"],
            "description": food["description"],
            "dataType": food.get("dataType"),
        }
        for food in foods
        if isinstance(food, dict)
        and isinstance(food.get("fdcId"), int)
        and isinstance(food.get("description"), str)
    ]


# Search results are cached in memory for a day (USDA allows about 1,000
# requests per hour per key), keyed by the lower-cased name.
SEARCH_CACHE_SECONDS = 24 * 60 * 60
SEARCH_CACHE_MAX = 2000
_search_cache: dict[tuple[str, tuple[str, ...]], tuple[float, list[dict[str, Any]]]] = {}


def cached_search_ingredient(
    ingredient_name: str, data_types: list[str] | None = None
) -> list[dict[str, Any]]:
    """search_ingredient with a bounded in-memory cache."""
    key = (ingredient_name.lower(), tuple(sorted(data_types or SEARCH_DATA_TYPES)))
    now = time.monotonic()
    hit = _search_cache.get(key)
    if hit and now - hit[0] < SEARCH_CACHE_SECONDS:
        return hit[1]
    results = search_ingredient(ingredient_name, data_types)
    if len(_search_cache) >= SEARCH_CACHE_MAX:
        _search_cache.pop(next(iter(_search_cache)))  # drop the oldest entry
    _search_cache[key] = (now, results)
    return results


def normalize_food(food: dict[str, Any]) -> dict[str, Any]:
    """Normalize a full USDA food record without discarding nutrient units."""
    nutrients: list[dict[str, Any]] = []

    for item in food.get("foodNutrients", []):
        if not isinstance(item, dict):
            continue

        nutrient = item.get("nutrient")
        nutrient = nutrient if isinstance(nutrient, dict) else {}

        nutrient_id = nutrient.get("id", item.get("nutrientId"))
        name = nutrient.get("name", item.get("nutrientName"))
        amount = item.get("amount", item.get("value"))
        unit = nutrient.get("unitName", item.get("unitName"))

        # Missing measurements must remain missing, not become numeric zero.
        if not isinstance(name, str) or not name or not isinstance(amount, (int, float)):
            continue

        nutrients.append(
            {
                "nutrientId": nutrient_id if isinstance(nutrient_id, int) else None,
                "name": name,
                "amount": float(amount),
                "unit": unit if isinstance(unit, str) else None,
            }
        )

    data_type = food.get("dataType")
    serving_size = food.get("servingSize")
    serving_size_unit = food.get("servingSizeUnit")

    # Foundation, SR Legacy and FNDDS nutrient values are reported per 100 g.
    # Branded records use the label serving basis, which is retained separately.
    if data_type in PER_100G_DATA_TYPES:
        basis_quantity: float | None = 100.0
        basis_unit: str | None = "g"
    elif data_type == "Branded" and isinstance(serving_size, (int, float)):
        basis_quantity = float(serving_size)
        basis_unit = serving_size_unit if isinstance(serving_size_unit, str) else None
    else:
        basis_quantity = None
        basis_unit = None

    portions = food.get("foodPortions")
    if not isinstance(portions, list):
        portions = []

    publication_date = food.get("publicationDate")

    return {
        "fdcId": food["fdcId"],
        "description": food["description"],
        "dataType": data_type if isinstance(data_type, str) else None,
        "nutrients": nutrients,
        "portions": portions,
        "basisQuantity": basis_quantity,
        "basisUnit": basis_unit,
        "servingSize": float(serving_size) if isinstance(serving_size, (int, float)) else None,
        "servingSizeUnit": serving_size_unit if isinstance(serving_size_unit, str) else None,
        "sourceRelease": publication_date if isinstance(publication_date, str) else None,
    }


def get_food_details(fdc_id: int) -> dict[str, Any]:
    """Retrieve and normalize the complete USDA record for a selected FDC ID."""
    response = requests.get(
        f"{BASE_URL}/food/{fdc_id}",
        headers={"X-Api-Key": _api_key()},
        timeout=30,
    )
    response.raise_for_status()

    food = response.json()
    if not isinstance(food, dict) or food.get("fdcId") != fdc_id:
        raise ValueError("USDA returned an unexpected food record")

    return normalize_food(food)

import os
import time
import unittest
from unittest.mock import patch

import requests

import nutrition
from nutrition import cached_search_ingredient, clean_ingredient_name, get_food_details, normalize_food, search_ingredient


class NutritionNormalizationTests(unittest.TestCase):
    def test_normalizes_foundation_food_and_keeps_nutrient_units(self):
        food = {
            "fdcId": 123456,
            "description": "Chicken breast, cooked",
            "dataType": "Foundation",
            "publicationDate": "2025-04-01",
            "foodNutrients": [
                {
                    "nutrient": {
                        "id": 1003,
                        "name": "Protein",
                        "unitName": "g",
                    },
                    "amount": 31.0,
                },
                {
                    "nutrient": {
                        "id": 1008,
                        "name": "Energy",
                        "unitName": "kcal",
                    },
                    "amount": 165.0,
                },
            ],
            "foodPortions": [],
        }

        result = normalize_food(food)

        self.assertEqual(result["fdcId"], 123456)
        self.assertEqual(result["basisQuantity"], 100.0)
        self.assertEqual(result["basisUnit"], "g")
        self.assertEqual(result["sourceRelease"], "2025-04-01")
        self.assertEqual(result["nutrients"][0]["name"], "Protein")
        self.assertEqual(result["nutrients"][0]["unit"], "g")

    def test_branded_food_uses_label_serving_basis(self):
        result = normalize_food(
            {
                "fdcId": 789,
                "description": "Packaged food",
                "dataType": "Branded",
                "servingSize": 30,
                "servingSizeUnit": "g",
                "foodNutrients": [],
            }
        )

        self.assertEqual(result["basisQuantity"], 30.0)
        self.assertEqual(result["basisUnit"], "g")
        self.assertEqual(result["servingSize"], 30.0)

    def test_missing_nutrient_amount_is_not_converted_to_zero(self):
        result = normalize_food(
            {
                "fdcId": 123,
                "description": "Test food",
                "dataType": "Foundation",
                "foodNutrients": [
                    {
                        "nutrient": {
                            "id": 1003,
                            "name": "Protein",
                            "unitName": "g",
                        },
                        "amount": None,
                    }
                ],
            }
        )
        self.assertEqual(result["nutrients"], [])

    def test_api_key_is_required(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(RuntimeError, "USDA_API_KEY"):
                search_ingredient("chicken breast")


class NutritionRequestTests(unittest.TestCase):
    @patch("nutrition.requests.post")
    @patch.dict(os.environ, {"USDA_API_KEY": "test-key"})
    def test_search_returns_lightweight_candidates(self, post):
        post.return_value.json.return_value = {
            "foods": [
                {
                    "fdcId": 123456,
                    "description": "Chicken breast, cooked",
                    "dataType": "Foundation",
                    "foodNutrients": [],
                }
            ]
        }
        post.return_value.raise_for_status.return_value = None

        result = search_ingredient("chicken breast")

        self.assertEqual(
            result,
            [
                {
                    "fdcId": 123456,
                    "description": "Chicken breast, cooked",
                    "dataType": "Foundation",
                }
            ],
        )
        self.assertEqual(post.call_args.kwargs["headers"]["X-Api-Key"], "test-key")
        self.assertNotIn("params", post.call_args.kwargs)
        self.assertEqual(post.call_args.kwargs["json"]["pageSize"], 25)
        self.assertEqual(post.call_args.kwargs["json"]["dataType"], nutrition.SEARCH_DATA_TYPES)

    @patch("nutrition.requests.post")
    @patch.dict(os.environ, {"USDA_API_KEY": "test-key"})
    def test_search_can_be_limited_to_generic_data_types(self, post):
        post.return_value.json.return_value = {"foods": []}
        post.return_value.raise_for_status.return_value = None
        search_ingredient("mustard", ["SR Legacy", "Foundation"])
        self.assertEqual(post.call_args.kwargs["json"]["dataType"], ["Foundation", "SR Legacy"])

    @patch("nutrition.requests.get")
    @patch.dict(os.environ, {"USDA_API_KEY": "test-key"})
    def test_get_food_details_retrieves_and_normalizes_record(self, get):
        get.return_value.json.return_value = {
            "fdcId": 123456,
            "description": "Chicken breast, cooked",
            "dataType": "Foundation",
            "foodNutrients": [],
        }
        get.return_value.raise_for_status.return_value = None

        result = get_food_details(123456)

        self.assertEqual(result["fdcId"], 123456)
        self.assertEqual(result["basisUnit"], "g")
        self.assertIn("/food/123456", get.call_args.args[0])


class SearchCacheTests(unittest.TestCase):
    def setUp(self):
        nutrition._search_cache.clear()

    def test_repeat_searches_reuse_the_first_result(self):
        with patch("nutrition.search_ingredient", return_value=[{"fdcId": 1}]) as search:
            self.assertEqual(cached_search_ingredient("Olive Oil"), [{"fdcId": 1}])
            self.assertEqual(cached_search_ingredient("olive oil"), [{"fdcId": 1}])
            cached_search_ingredient("olive oil", ["Branded"])
        self.assertEqual(search.call_count, 2)

    def test_expired_entries_are_fetched_again(self):
        with patch("nutrition.search_ingredient", return_value=[]) as search:
            cached_search_ingredient("rice")
            with patch("nutrition.time.monotonic", return_value=time.monotonic() + nutrition.SEARCH_CACHE_SECONDS + 1):
                cached_search_ingredient("rice")
        self.assertEqual(search.call_count, 2)


class IngredientNameCleaningTests(unittest.TestCase):
    def test_keeps_ordinary_names(self):
        self.assertEqual(clean_ingredient_name("  Extra-virgin olive oil "), "Extra-virgin olive oil")
        self.assertEqual(clean_ingredient_name("jalape\u00f1o"), "jalape\u00f1o")

    def test_strips_control_characters_and_symbols(self):
        self.assertEqual(clean_ingredient_name("salt\x00\n<script>"), "salt script")
        self.assertEqual(clean_ingredient_name("rice {\"q\": 1}"), "rice q 1")

    def test_rejects_names_without_letters_or_out_of_range(self):
        self.assertIsNone(clean_ingredient_name("123 456"))
        self.assertIsNone(clean_ingredient_name("a"))
        self.assertIsNone(clean_ingredient_name("x" * 161))


if __name__ == "__main__":
    unittest.main()

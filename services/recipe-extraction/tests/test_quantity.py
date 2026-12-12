import json
import unittest
from pathlib import Path

from quantity import parse_quantity, split_quantity_unit

CASES = json.loads(
    (Path(__file__).resolve().parents[3] / "tests" / "fixtures" / "quantity-cases.json").read_text("utf-8")
)


class ParseQuantityTests(unittest.TestCase):
    def test_shared_cases(self):
        for case in CASES:
            with self.subTest(text=case["text"]):
                parsed = parse_quantity(case["text"])
                expected = case["expect"]
                if expected is None:
                    self.assertIsNone(parsed)
                    continue
                self.assertIsNotNone(parsed)
                self.assertAlmostEqual(parsed.amount, expected["amount"], places=6)
                self.assertEqual(parsed.unit, expected["unit"])
                self.assertEqual(parsed.size, expected["size"])

    def test_numbers_and_rejects(self):
        self.assertEqual(parse_quantity(3).unit, "count")
        self.assertIsNone(parse_quantity(0))
        self.assertIsNone(parse_quantity(True))


class SplitQuantityUnitTests(unittest.TestCase):
    def test_storage_form(self):
        self.assertEqual(split_quantity_unit("2 tbsp", None), (2, "tbsp"))
        self.assertEqual(split_quantity_unit("1/2 tsp", None), (0.5, "tsp"))
        self.assertEqual(split_quantity_unit("800g", "g"), (800, "g"))
        self.assertEqual(split_quantity_unit("2", "count"), (2, None))
        self.assertEqual(split_quantity_unit("2 large", None), (2, "large"))
        self.assertEqual(split_quantity_unit(3, "cloves"), (3, "cloves"))
        self.assertEqual(split_quantity_unit("1", "Cup"), (1, "cup"))
        self.assertEqual(split_quantity_unit("to taste", None), ("to taste", None))
        self.assertEqual(split_quantity_unit(None, None), (None, None))



class ExtractionStorageTests(unittest.TestCase):
    def test_extraction_stores_numeric_quantity_and_separate_unit(self):
        import main

        recipe = main.map_recipe_to_legacy(
            {
                "title": "Test", "servings": None, "prep_minutes": None, "cook_minutes": None,
                "sections": [{"name": None, "steps": ["Cook."], "ingredients": [
                    {"item": "corn starch", "quantity": "2 tbsp", "unit": None, "estimated": False, "said": "two tablespoons", "notes": None},
                    {"item": "chicken", "quantity": "800g", "unit": "g", "estimated": False, "said": None, "notes": None},
                    {"item": "salt", "quantity": "to taste", "unit": None, "estimated": False, "said": None, "notes": None},
                ]}],
                "tips": [],
            }
        )
        rows = [(i["quantity"], i["unit"], i["said"]) for i in recipe["ingredients"]]
        self.assertEqual(rows[0], (2, "tbsp", "two tablespoons"))
        self.assertEqual(rows[1][:2], (800, "g"))
        self.assertEqual(rows[2][:2], ("to taste", None))


if __name__ == "__main__":
    unittest.main()

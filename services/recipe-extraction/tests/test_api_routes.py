import unittest

from main import app


class NutritionRouteRegistrationTests(unittest.TestCase):
    def test_nutrition_routes_are_added_without_removing_extraction_routes(self):
        routes = {
            route.path: route.methods
            for route in app.routes
            if hasattr(route, "methods")
        }

        self.assertIn("POST", routes["/nutrition/search"])
        self.assertIn("GET", routes["/nutrition/foods/{fdc_id}"])
        self.assertIn("POST", routes["/extract"])
        self.assertIn("POST", routes["/extract-link"])


class NutritionSearchDataTypeTests(unittest.TestCase):
    def test_data_types_are_passed_through_and_validated(self):
        from unittest.mock import patch
        from fastapi.testclient import TestClient

        client = TestClient(app)
        with patch("main.cached_search_ingredient", return_value=[]) as search:
            ok = client.post("/nutrition/search", json={"name": "mustard", "dataTypes": ["SR Legacy"]})
            bad = client.post("/nutrition/search", json={"name": "mustard", "dataTypes": ["Made up"]})
        self.assertEqual(ok.status_code, 200)
        search.assert_called_once_with("mustard", ["SR Legacy"])
        self.assertEqual(bad.status_code, 422)


if __name__ == "__main__":
    unittest.main()

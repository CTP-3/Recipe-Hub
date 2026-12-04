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


if __name__ == "__main__":
    unittest.main()

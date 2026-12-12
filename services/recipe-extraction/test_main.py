"""Unit tests for main.py. Panoscribe, the AI model, ffmpeg and downloads are
all mocked, so no services are needed. Run from the repo root:
./.venv/bin/python -m unittest discover -s services/recipe-extraction -p 'test_*.py'
"""

import json
import os
import logging
import base64
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import main
from fastapi import HTTPException


def valid_recipe():
    """A recipe that passes validate_recipe; tests copy and break it."""
    return {
        "title": "Cajun Salmon",
        "servings": 4,
        "prep_minutes": 10,
        "cook_minutes": 20,
        "sections": [
            {
                "name": None,
                "ingredients": [
            {
                "item": "salmon",
                "quantity": 4,
                "unit": "fillets",
                "estimated": False,
                "said": "four salmon fillets",
                "notes": None,
            },
            {
                "item": "paprika",
                "quantity": 1,
                "unit": "teaspoon",
                "estimated": True,
                "said": "some paprika",
                "notes": "Estimated from the vague amount stated.",
            },
                ],
                "steps": ["Season the salmon.", "Bake until cooked through."],
            }
        ],
        "tips": ["Check the salmon for doneness."],
    }


def ingredient(item, quantity, unit):
    return {"item": item, "quantity": quantity, "unit": unit,
            "estimated": False, "said": None, "notes": None}


def cinnamon_rolls():
    """A three-component recipe, as the model returns it."""
    return {
        "title": "Cinnamon Rolls",
        "servings": 12,
        "prep_minutes": 30,
        "cook_minutes": 25,
        "sections": [
            {
                "name": "Dough",
                "ingredients": [
                    ingredient("flour", "4", "cups"),
                    ingredient("butter", "1/2", "cup"),
                    ingredient("milk", "1", "cup"),
                ],
                "steps": ["Mix the dough.", "Let it rise for an hour."],
            },
            {
                "name": "Filling",
                "ingredients": [
                    ingredient("butter", "1/2", "cup"),
                    ingredient("brown sugar", "1", "cup"),
                    ingredient("cinnamon", "2", "tbsp"),
                ],
                "steps": ["Spread the butter.", "Sprinkle sugar and cinnamon.", "Roll up and cut."],
            },
            {
                "name": "Icing",
                "ingredients": [
                    ingredient("cream cheese", "4", "oz"),
                    ingredient("powdered sugar", "1", "cup"),
                ],
                "steps": ["Beat until smooth and spread on the warm rolls."],
            },
        ],
        "tips": [],
    }


def completion(content, finish_reason="stop"):
    """A fake OpenAI chat completion carrying `content`."""
    return SimpleNamespace(
        choices=[
            SimpleNamespace(
                finish_reason=finish_reason,
                message=SimpleNamespace(content=content),
            )
        ]
    )


class RecipeExtractionTests(unittest.TestCase):
    def test_local_service_defaults_use_shared_folder_and_host_panoscribe(self):
        self.assertEqual(
            main.configured_shared_dir(),
            Path(main.__file__).resolve().parent / "shared-videos",
        )
        self.assertEqual(
            main.configured_panoscribe_url(),
            "http://127.0.0.1:9000",
        )
        self.assertEqual(main.configured_shared_dir("/shared"), Path("/shared"))
        self.assertEqual(
            main.configured_panoscribe_url("http://panoscribe-api:9000/"),
            "http://panoscribe-api:9000",
        )

    def test_extract_cover_frame_returns_persistent_image_payload(self):
        end_frame = b"\xff\xd8" + b"e" * 1_500
        start_frame = b"\xff\xd8" + b"s" * 1_200
        with patch(
            "main.subprocess.run",
            side_effect=[
                SimpleNamespace(stdout="12.0"),
                SimpleNamespace(stdout=end_frame),
                SimpleNamespace(stdout=start_frame),
            ],
        ) as run:
            cover = main.extract_cover_frame(Path("/shared/video.mp4"))

        self.assertEqual(cover["mime_type"], "image/jpeg")
        self.assertEqual(base64.b64decode(cover["data"]), end_frame)
        self.assertEqual(run.call_count, 3)
        # Samples near the end (92%) and near the start (1 s cap) of the video.
        self.assertEqual(run.call_args_list[1].args[0][4], str(12.0 * 0.92))
        self.assertEqual(run.call_args_list[2].args[0][4], "1.0")

    def test_extract_cover_frame_prefers_the_more_detailed_opening_frame(self):
        faded_end = b"\xff\xd8" + b"e" * 1_100
        dish_at_start = b"\xff\xd8" + b"s" * 4_000
        with patch(
            "main.subprocess.run",
            side_effect=[
                SimpleNamespace(stdout="30.0"),
                SimpleNamespace(stdout=faded_end),
                SimpleNamespace(stdout=dish_at_start),
            ],
        ):
            cover = main.extract_cover_frame(Path("/shared/video.mp4"))

        self.assertEqual(base64.b64decode(cover["data"]), dish_at_start)

    def test_extract_cover_frame_falls_back_to_the_middle(self):
        middle = b"\xff\xd8" + b"m" * 2_000
        with patch(
            "main.subprocess.run",
            side_effect=[
                SimpleNamespace(stdout="20.0"),
                SimpleNamespace(stdout=b"tiny"),
                main.subprocess.CalledProcessError(1, "ffmpeg"),
                SimpleNamespace(stdout=middle),
            ],
        ) as run:
            cover = main.extract_cover_frame(Path("/shared/video.mp4"))

        self.assertEqual(base64.b64decode(cover["data"]), middle)
        self.assertEqual(run.call_args_list[3].args[0][4], "10.0")

    def test_extract_cover_frame_gracefully_handles_unavailable_ffmpeg(self):
        with patch("main.subprocess.run", side_effect=FileNotFoundError):
            self.assertIsNone(main.extract_cover_frame(Path("/shared/video.mp4")))

    def test_link_download_streams_video_within_configured_limit(self):
        response = Mock()
        response.status_code = 200
        response.headers = {
            "content-type": "video/mp4",
            "content-length": "12",
        }
        response.iter_content.return_value = iter([b"recipe ", b"video"])
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)

        with tempfile.TemporaryDirectory() as temp_dir, patch(
            "main.requests.get", return_value=response
        ), patch("main.assert_public_host"):
            path = Path(temp_dir) / "recipe.mp4"
            main.download_video(
                "https://edge-api-v3.smvd.xyz/rproxy/video",
                path,
            )

            self.assertEqual(path.read_bytes(), b"recipe video")

    def test_link_download_rejects_video_over_limit_while_streaming(self):
        response = Mock()
        response.status_code = 200
        response.headers = {"content-type": "video/mp4", "content-length": "4"}
        response.iter_content.return_value = iter([b"1234", b"5678"])
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)

        with tempfile.TemporaryDirectory() as temp_dir, patch.object(
            main, "MAX_LINK_VIDEO_SIZE", 7
        ), patch("main.requests.get", return_value=response), patch("main.assert_public_host"):
            with self.assertRaises(HTTPException) as raised:
                main.download_video(
                    "https://edge-api-v3.smvd.xyz/rproxy/video",
                    Path(temp_dir) / "recipe.mp4",
                )

        self.assertEqual(raised.exception.status_code, 413)
        self.assertEqual(
            raised.exception.detail,
            main.LINK_VIDEO_TOO_LARGE_DETAIL,
        )
        self.assertEqual(response.iter_content.call_count, 1)

    def test_link_download_rejects_oversize_content_length_before_streaming(self):
        response = Mock()
        response.status_code = 200
        response.headers = {
            "content-type": "video/mp4",
            "content-length": "8",
        }
        response.iter_content.return_value = iter([b"12345678"])
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)

        with tempfile.TemporaryDirectory() as temp_dir, patch.object(
            main, "MAX_LINK_VIDEO_SIZE", 7
        ), patch("main.requests.get", return_value=response), patch("main.assert_public_host"):
            with self.assertRaises(HTTPException) as raised:
                main.download_video(
                    "https://edge-api-v3.smvd.xyz/rproxy/video",
                    Path(temp_dir) / "recipe.mp4",
                )

        self.assertEqual(raised.exception.status_code, 413)
        response.iter_content.assert_not_called()

    def test_panoscribe_evidence_keeps_speech_and_deduplicates_ocr(self):
        segments = [
            {"source": "SPEECH", "text": "Season the salmon."},
            {"source": "ON-SCREEN", "text": "Cajun seasoning", "start": 1.0},
            {"source": "ON-SCREEN", "text": "  CAJUN   seasoning ", "start": 2.0},
            {"source": "ON-SCREEN", "text": "400 F", "start": 3.0},
        ]
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "recipe.mp4"
            path.touch()
            with patch.object(main, "SHARED_DIR", Path(temp_dir)), patch.object(
                main, "PANOSCRIBE_SHARED_DIR", Path("/shared")
            ), patch("main.requests.post") as submit, patch(
                "main.requests.get"
            ) as poll, patch("main.time.sleep"):
                submit.return_value.json.return_value = {"job_id": "job-id"}
                poll.return_value.json.return_value = {
                    "status": "done",
                    "result": {"segments": segments},
                }

                evidence = main.transcribe_with_panoscribe(path)

        self.assertEqual(
            submit.call_args.kwargs["json"],
            {"source": "/shared/recipe.mp4", "ocr": True},
        )
        self.assertEqual(evidence["transcript"], "Season the salmon.")
        self.assertEqual(
            evidence["ocr_candidates"],
            [
                {"time": 1.0, "text": "Cajun seasoning"},
                {"time": 3.0, "text": "400 F"},
            ],
        )

    def test_summarize_uses_json_schema_and_returns_valid_recipe(self):
        client = Mock()
        client.chat.completions.create.return_value = completion(
            json.dumps(valid_recipe())
        )

        model, recipe, finish_reason = main.generate_structured_recipe(
            client, "recipe evidence"
        )

        self.assertEqual(model, "summarize")
        self.assertEqual(recipe, valid_recipe())
        self.assertEqual(finish_reason, "stop")
        call = client.chat.completions.create.call_args.kwargs
        self.assertEqual(call["model"], "summarize")
        self.assertEqual(call["response_format"]["type"], "json_schema")
        schema = call["response_format"]["json_schema"]
        self.assertTrue(schema["strict"])
        self.assertEqual(
            set(schema["schema"]["required"]),
            {
                "title",
                "servings",
                "prep_minutes",
                "cook_minutes",
                "sections",
                "tips",
            },
        )
        section = schema["schema"]["properties"]["sections"]["items"]
        self.assertEqual(set(section["required"]), {"name", "ingredients", "steps"})

    def test_invalid_summarize_json_falls_back_to_generate(self):
        client = Mock()
        client.chat.completions.create.side_effect = [
            completion('{"title":"unterminated'),
            completion(json.dumps(valid_recipe())),
        ]

        model, recipe, _ = main.generate_structured_recipe(client, "evidence")

        self.assertEqual(model, "generate")
        self.assertEqual(recipe, valid_recipe())
        self.assertEqual(
            [
                call.kwargs["model"]
                for call in client.chat.completions.create.call_args_list
            ],
            ["summarize", "generate"],
        )

    def test_response_under_the_limit_uses_the_raised_output_budget(self):
        client = Mock()
        client.chat.completions.create.return_value = completion(
            json.dumps(valid_recipe())
        )

        model, recipe, _ = main.generate_structured_recipe(client, "evidence")

        self.assertEqual((model, recipe), ("summarize", valid_recipe()))
        self.assertEqual(client.chat.completions.create.call_count, 1)
        call = client.chat.completions.create.call_args.kwargs
        self.assertEqual(call["max_tokens"], 8_192)
        self.assertNotIn(main.COMPACT_PROMPT, call["messages"][0]["content"])

    def test_truncated_response_is_retried_compact_on_the_same_model(self):
        client = Mock()
        client.chat.completions.create.side_effect = [
            completion('{"title":"Cajun', finish_reason="length"),
            completion(json.dumps(valid_recipe())),
        ]

        model, recipe, _ = main.generate_structured_recipe(client, "evidence")

        self.assertEqual((model, recipe), ("summarize", valid_recipe()))
        first, retry = [
            call.kwargs for call in client.chat.completions.create.call_args_list
        ]
        self.assertEqual(retry["model"], "summarize")
        self.assertNotIn(main.COMPACT_PROMPT, first["messages"][0]["content"])
        self.assertIn(main.COMPACT_PROMPT, retry["messages"][0]["content"])
        self.assertIn("said and notes to null", retry["messages"][0]["content"])

    def test_truncated_compact_response_says_the_video_is_too_long(self):
        client = Mock()
        client.chat.completions.create.side_effect = [
            completion('{"title":"Cajun', finish_reason="length"),
            completion('{"title":"Cajun', finish_reason="length"),
        ]

        with self.assertRaises(HTTPException) as raised:
            main.generate_structured_recipe(client, "evidence")

        self.assertEqual(raised.exception.status_code, 422)
        self.assertEqual(
            raised.exception.detail,
            "This video is too long to turn into a recipe.",
        )
        self.assertEqual(client.chat.completions.create.call_count, 2)

    def test_truncation_after_falling_back_to_generate_still_says_too_long(self):
        client = Mock()
        client.chat.completions.create.side_effect = [
            completion('{"title":"unterminated'),
            completion('{"title":"Cajun', finish_reason="length"),
            completion('{"title":"Cajun', finish_reason="length"),
        ]

        with self.assertRaises(HTTPException) as raised:
            main.generate_structured_recipe(client, "evidence")

        self.assertEqual(raised.exception.status_code, 422)
        self.assertEqual(
            raised.exception.detail,
            "This video is too long to turn into a recipe.",
        )

    def test_no_request_is_ever_repeated_unchanged(self):
        scenarios = [
            [("length", '{"t'), ("length", '{"t')],
            [("length", '{"t'), ("stop", "{}"), ("length", '{"t')],
            [("stop", "{}"), ("length", '{"t'), ("length", '{"t')],
            [("stop", "{}"), ("stop", "{}")],
        ]
        for responses in scenarios:
            with self.subTest(responses=responses):
                client = Mock()
                client.chat.completions.create.side_effect = [
                    completion(content, finish_reason=reason)
                    for reason, content in responses
                ]

                with self.assertRaises(HTTPException):
                    main.generate_structured_recipe(client, "evidence")

                requests = [
                    (call.kwargs["model"], call.kwargs["messages"][0]["content"])
                    for call in client.chat.completions.create.call_args_list
                ]
                self.assertEqual(len(requests), len(responses))
                self.assertEqual(len(set(requests)), len(requests))

    def test_prompt_keeps_said_notes_and_tips_brief(self):
        self.assertIn("copy only the few words that state the amount", main.PROMPT)
        self.assertIn("notes is one short phrase", main.PROMPT)
        self.assertIn("at most three tips", main.PROMPT)

    def test_content_filtered_summarize_response_falls_back_to_generate(self):
        client = Mock()
        client.chat.completions.create.side_effect = [
            completion(json.dumps(valid_recipe()), finish_reason="content_filter"),
            completion(json.dumps(valid_recipe())),
        ]

        model, recipe, _ = main.generate_structured_recipe(client, "evidence")

        self.assertEqual(model, "generate")
        self.assertEqual(recipe, valid_recipe())

    def test_invalid_generate_response_returns_structured_service_error(self):
        client = Mock()
        client.chat.completions.create.side_effect = [
            completion("{}"),
            completion("{}"),
        ]

        with self.assertRaises(HTTPException) as raised:
            main.generate_structured_recipe(client, "evidence")

        self.assertEqual(raised.exception.status_code, 502)
        self.assertEqual(
            [
                call.kwargs["model"]
                for call in client.chat.completions.create.call_args_list
            ],
            ["summarize", "generate"],
        )

    def test_estimated_ingredient_without_optional_note_is_valid(self):
        recipe = valid_recipe()
        recipe["sections"][0]["ingredients"][1]["notes"] = None

        validated, reason = main.validate_recipe(recipe)

        self.assertEqual(reason, "valid")
        self.assertEqual(validated["sections"][0]["ingredients"][1]["quantity"], 1)
        self.assertTrue(validated["sections"][0]["ingredients"][1]["estimated"])
        self.assertIsNone(validated["sections"][0]["ingredients"][1]["notes"])

    def test_estimated_ingredient_without_usable_quantity_is_rejected(self):
        recipe = valid_recipe()
        recipe["sections"][0]["ingredients"][1]["quantity"] = "  "

        validated, reason = main.validate_recipe(recipe)

        self.assertIsNone(validated)
        self.assertEqual(reason, "invalid_schema")

    def test_estimate_without_an_amount_becomes_an_unknown_quantity(self):
        recipe = valid_recipe()
        recipe["sections"][0]["ingredients"][1]["quantity"] = None
        recipe["sections"][0]["ingredients"][1]["estimated"] = True

        validated, reason = main.validate_recipe(recipe)

        self.assertEqual(reason, "valid")
        self.assertIsNone(validated["sections"][0]["ingredients"][1]["quantity"])
        self.assertFalse(validated["sections"][0]["ingredients"][1]["estimated"])

    def test_unit_already_in_the_quantity_is_not_repeated(self):
        self.assertIsNone(main.unit_without_repeat("2 lbs", "lbs"))
        self.assertEqual(main.unit_without_repeat("2", "lbs"), "lbs")
        self.assertEqual(main.unit_without_repeat(2, "lbs"), "lbs")

    def test_exact_repeated_ingredients_are_dropped_keeping_the_first(self):
        recipe = valid_recipe()

        def row(item, quantity, unit, said=None):
            return {"item": item, "quantity": quantity, "unit": unit,
                    "estimated": False, "said": said, "notes": None}

        recipe["sections"][0]["ingredients"] = [
            row("Garlic", "2", "cloves", said="two cloves"),
            row("garlic  ,", 2, "Cloves"),
            row("Butter", "1", "tbsp"),
            row("Butter", "2", "tbsp"),
            row("salt", None, None),
            row("Salt.", None, None),
            row("eggs", "2", None),
        ]

        mapped = main.map_recipe_to_legacy(recipe)

        self.assertEqual(
            [(i["name"], i["quantity"], i["unit"]) for i in mapped["ingredients"]],
            [("Garlic", 2, "cloves"), ("Butter", 1, "tbsp"), ("Butter", 2, "tbsp"),
             ("salt", None, None), ("eggs", 2, None)],
        )
        self.assertEqual(mapped["ingredients"][0]["said"], "two cloves")

    def test_multi_component_recipe_keeps_every_section(self):
        client = Mock()
        client.chat.completions.create.return_value = completion(
            json.dumps(cinnamon_rolls())
        )

        _, recipe, _ = main.generate_structured_recipe(client, "evidence")
        mapped = main.map_recipe_to_legacy(recipe)

        self.assertEqual(
            [(row.get("section"), row["name"]) for row in mapped["ingredients"]],
            [
                ("Dough", "flour"), ("Dough", "butter"), ("Dough", "milk"),
                ("Filling", "butter"), ("Filling", "brown sugar"),
                ("Filling", "cinnamon"),
                ("Icing", "cream cheese"), ("Icing", "powdered sugar"),
            ],
        )
        self.assertEqual(
            [(step["section"], step["step"]) for step in mapped["instructions"]],
            [("Dough", 1), ("Dough", 2), ("Filling", 1), ("Filling", 2),
             ("Filling", 3), ("Icing", 1)],
        )
        self.assertEqual(len(mapped["steps"]), 6)

    def test_single_section_recipe_is_stored_without_section_names(self):
        recipe = valid_recipe()
        recipe["sections"][0]["name"] = "Cajun Salmon"

        mapped = main.map_recipe_to_legacy(recipe)

        self.assertTrue(all("section" not in row for row in mapped["ingredients"]))
        self.assertEqual(
            mapped["instructions"],
            [{"step": 1, "instruction": "Season the salmon."},
             {"step": 2, "instruction": "Bake until cooked through."}],
        )

    def test_repeats_are_dropped_within_a_section_but_not_across(self):
        recipe = cinnamon_rolls()
        recipe["sections"][1]["ingredients"].append(ingredient("Butter.", "1/2", "cup"))

        mapped = main.map_recipe_to_legacy(recipe)

        butter = [row.get("section") for row in mapped["ingredients"] if row["name"].lower().startswith("butter")]
        self.assertEqual(butter, ["Dough", "Filling"])

    def test_recipe_without_sections_or_with_bad_section_is_rejected(self):
        for change in (
            lambda r: r.update(sections=[]),
            lambda r: r["sections"][0].pop("name"),
            lambda r: r["sections"][0].update(name=3),
            lambda r: r["sections"][1].update(steps=[" "]),
        ):
            with self.subTest(change=change):
                recipe = cinnamon_rolls()
                change(recipe)
                self.assertEqual(main.validate_recipe(recipe), (None, "invalid_schema"))

    def test_blank_section_name_becomes_none_and_long_ones_are_cut(self):
        recipe = cinnamon_rolls()
        recipe["sections"][0]["name"] = "  "
        recipe["sections"][1]["name"] = "F" * 300

        validated, _ = main.validate_recipe(recipe)

        self.assertIsNone(validated["sections"][0]["name"])
        self.assertEqual(len(validated["sections"][1]["name"]), 100)

    def test_prompt_asks_for_every_component_as_a_section(self):
        self.assertIn("Return every component the video makes as its own section", main.PROMPT)
        self.assertIn("List each ingredient once within a section", main.PROMPT)

    def test_ocr_under_the_cap_is_kept_whole(self):
        candidates = [{"time": t, "text": f"line {t}"} for t in range(50)]

        lines = main.sample_ocr_lines(candidates)

        self.assertEqual(len(lines), 50)
        self.assertEqual(lines[-1], "49s: line 49")

    def test_ocr_over_the_cap_is_spread_across_the_whole_video(self):
        candidates = [{"time": t, "text": "x" * 200} for t in range(300)]

        lines = main.sample_ocr_lines(candidates)

        self.assertLessEqual(sum(len(line) + 1 for line in lines), 12_000)
        self.assertGreater(len(lines), 40)
        times = [int(line.split("s:")[0]) for line in lines]
        self.assertEqual(times, sorted(times))
        self.assertEqual(times[0], 0)
        self.assertEqual(times[-1], 299)

    def test_extraction_sends_late_on_screen_text_to_the_model(self):
        candidates = [{"time": t, "text": f"dough line {t}"} for t in range(60)]
        candidates.append({"time": 90, "text": "ICING: cream cheese, powdered sugar"})
        client = Mock()
        client.chat.completions.create.return_value = completion(
            json.dumps(cinnamon_rolls())
        )
        with patch.object(main, "transcribe_with_panoscribe", return_value={
            "provider": "panoscribe", "transcript": "", "ocr_candidates": candidates,
        }), patch.object(main, "OpenAI", return_value=client), patch.object(
            main, "extract_cover_frame", return_value=None
        ), patch.dict(os.environ, {"CLASSROOM_AI_URL": "http://ai", "CLASSROOM_AI_KEY": "k"}):
            main.extract_recipe(main.SHARED_DIR / "video.mp4")

        evidence = client.chat.completions.create.call_args.kwargs["messages"][1]["content"]
        self.assertIn("ICING: cream cheese, powdered sugar", evidence)

    def test_prompt_asks_for_each_ingredient_once(self):
        self.assertIn("List each ingredient once", main.PROMPT)

    def test_blank_explicit_quantity_is_rejected(self):
        recipe = valid_recipe()
        recipe["sections"][0]["ingredients"][0]["quantity"] = " "

        validated, reason = main.validate_recipe(recipe)

        self.assertIsNone(validated)
        self.assertEqual(reason, "invalid_schema")

    def test_extraction_maps_legacy_fields_and_preserves_quantity_evidence(self):
        client = Mock()
        client.chat.completions.create.return_value = completion(
            json.dumps(valid_recipe())
        )
        with patch.dict(
            "os.environ",
            {
                "CLASSROOM_AI_URL": "https://classroom-ai.example/v1",
                "CLASSROOM_AI_KEY": "test-key-not-for-logs",
            },
        ), patch(
            "main.transcribe_with_panoscribe",
            return_value={
                "provider": "panoscribe",
                "transcript": "Use four salmon fillets and some paprika.",
                "ocr_candidates": [
                    {"time": 1.5, "text": "Cajun seasoning"},
                ],
            },
        ), patch("main.OpenAI", return_value=client) as openai_client, self.assertLogs(
            "main", level=logging.INFO
        ) as captured_logs:
            result = main.extract_recipe(Path("/tmp/recipe.mp4"))

        openai_client.assert_called_once_with(
            base_url="https://classroom-ai.example/v1",
            api_key="test-key-not-for-logs",
            timeout=120.0,
            max_retries=0,
        )
        request = client.chat.completions.create.call_args.kwargs
        self.assertIn("Use four salmon fillets", request["messages"][1]["content"])
        self.assertIn("1.5s: Cajun seasoning", request["messages"][1]["content"])
        self.assertEqual(result["model"], "summarize")
        self.assertEqual(result["recipe"]["prep_time"], "10 min")
        self.assertEqual(
            result["recipe"]["instructions"][0]["instruction"],
            "Season the salmon.",
        )
        self.assertEqual(
            result["recipe"]["ingredients"][0]["said"],
            "four salmon fillets",
        )
        self.assertEqual(result["recipe"]["ingredients"][0]["quantity"], 4)
        self.assertEqual(result["recipe"]["ingredients"][0]["unit"], "fillets")
        self.assertTrue(result["recipe"]["ingredients"][1]["estimated"])
        self.assertEqual(result["recipe"]["ingredients"][1]["quantity"], 1)
        self.assertEqual(
            result["recipe"]["ingredients"][1]["notes"],
            valid_recipe()["sections"][0]["ingredients"][1]["notes"],
        )
        self.assertEqual(result["recipe"]["tips"], valid_recipe()["tips"])
        self.assertNotIn(
            "test-key-not-for-logs",
            "\n".join(captured_logs.output),
        )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    unittest.main()

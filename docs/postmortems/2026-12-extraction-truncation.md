# Long videos failed with "Classroom AI returned an invalid recipe."

**Filed:** reported from the live server log, no issue · **Fixed:** branch `fix/extraction-truncation` (PR number pending) · **Spec:** `docs/specs/media/video-inspection.md`

## Report

On the live server, recipe generation for longer TikTok videos failed. The
user saw "Classroom AI returned an invalid recipe." The `recipe-api` log
showed, on every attempt and for both models:

```
recipe_generation model=summarize finish_reason=length validation=truncated
recipe_generation model=generate finish_reason=length validation=truncated
```

Smallest reproduction: any video whose recipe JSON is longer than the output
budget; in tests, a fake client that returns `finish_reason="length"`.

## Expected vs actual

The spec said: "It requests a strict JSON schema from the `summarize` model
first, then tries `generate` once if the response is truncated, invalid JSON,
or does not validate. Requests allow 4,096 output tokens." The code did
exactly that. The spec didn't say what happens when a recipe can't fit in
4,096 tokens, and it presented the retry on `generate` as a remedy for
truncation, which it isn't.

## Root cause

- **The fallback repeated the failing request.** The `generate` request had
  the same prompt, the same evidence and the same 4,096-token budget as the
  `summarize` request. An answer cut off by length is cut off again by the
  same budget, so the fallback could never fix truncation. It only doubled
  the cost.
- **The answer was longer than it needed to be.** Every ingredient carries
  six required fields. The prompt asked for `said` to hold "the original
  words describing the amount", which in practice meant whole spoken
  sentences. It also asked for an estimate explanation in `notes`, each step
  as a "complete instruction", and an unbounded number of tips.
- **Evidence size was not the cause.** The transcript is capped at 50,000
  characters, on-screen text at 40 lines of 500 characters, and the
  description at 10,000 characters. That is large, but `finish_reason=length`
  is about the output budget, not the input.
- **The error hid the cause.** A truncated answer fell through to the generic
  "Classroom AI returned an invalid recipe.", so neither the user nor the
  error message said the video was too long.

## The fix

- **Larger budget, set in config.** The output budget is now 8,192 tokens by
  default and can be changed with `RECIPE_MAX_OUTPUT_TOKENS`, so it can be
  adjusted without a rebuild.
- **Shorter answers.** The prompt now limits `said` to the words that state
  the amount, keeps `notes` null unless it is needed (and then one short
  phrase), keeps each step to one or two short sentences, and allows at most
  three short tips.
- **A truncated answer is retried compact.** It is retried once on the same
  model with a compact instruction: `said` and `notes` null, no tips, and one
  short sentence per step. Every later request stays compact.
- **A clear error when nothing fits.** If a compact answer is still cut off,
  the service returns 422 "This video is too long to turn into a recipe."
- **No identical retries.** No request is sent twice unchanged.

## Why our defenses missed it

The test `test_truncated_summarize_response_falls_back_to_generate` asserted
the broken design. It modelled a truncated answer followed by a good one,
which a repeated request can't produce, so it passed while the real behavior
always failed. Nothing tested truncation on every attempt, and nothing
checked that a retry differs from the request that failed.

## What changed beyond the fix

- **Spec amended.** In `docs/specs/media/video-inspection.md`, Behavior now
  covers the budget, the brief-answer rules, the compact retry and the
  too-long 422. Examples, Verify and Constraints & decisions are updated too.
  `docs/specs/recipes/video-recipes.md` gains the too-long example.
- **Tests added** in `services/recipe-extraction/test_main.py`. They prove:
  - an answer under the limit uses the 8,192 budget and no compact
    instruction;
  - a truncated answer is retried compact on the same model;
  - a truncated compact answer returns the specific 422, including after
    falling back to `generate`;
  - across the failure patterns, no request is ever repeated unchanged.
- **Deployment and docs.** The setting is passed through `deploy/compose.yml`
  and documented in both `.env.example` files. The README cost table now
  says a recipe can take up to 3 Classroom AI calls.

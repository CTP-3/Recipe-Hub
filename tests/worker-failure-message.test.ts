// A failed job's message is shown to the user: deliberate messages pass
// through, unexpected errors (database, storage, network) do not.
import { describe, expect, it } from "vitest";
import { publicFailureMessage } from "../apps/worker/src/failure-message";

class FakePrismaError extends Error {}

describe("publicFailureMessage", () => {
  it("keeps messages thrown on purpose", () => {
    expect(publicFailureMessage(new Error("Uploaded video is unavailable."))).toBe("Uploaded video is unavailable.");
  });

  it("hides raw errors", () => {
    expect(publicFailureMessage(new FakePrismaError("connect ECONNREFUSED 10.0.0.5:5432"))).toBe("Recipe extraction failed.");
    expect(publicFailureMessage(new TypeError("fetch failed"))).toBe("Recipe extraction failed.");
    expect(publicFailureMessage("boom")).toBe("Recipe extraction failed.");
    expect(publicFailureMessage(new Error(""))).toBe("Recipe extraction failed.");
  });
});

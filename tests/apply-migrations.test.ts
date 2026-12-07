// The migration runner applies each file in a transaction with its
// _migrations record: a failure rolls back and records nothing.
import { describe, expect, it } from "vitest";
import { applyMigrations } from "../packages/db/src/apply-migrations";

function fakeSql(failOn: (sql: string) => boolean) {
  const calls: string[] = [];
  return {
    calls,
    sql: {
      exec: async (sql: string) => {
        calls.push(sql.trim().split("\n")[0]);
        if (failOn(sql)) throw new Error("boom");
      },
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [] };
      },
    },
  };
}

const isMigrationBody = (sql: string) =>
  !/^\s*(BEGIN|COMMIT|ROLLBACK)\s*$/.test(sql) && !sql.includes("CREATE TABLE IF NOT EXISTS _migrations");

describe("applyMigrations", () => {
  it("rolls back a failing migration and does not record it", async () => {
    const { sql, calls } = fakeSql(isMigrationBody);
    await expect(applyMigrations(sql)).rejects.toThrow(/failed and was rolled back/);
    const begin = calls.indexOf("BEGIN");
    expect(begin).toBeGreaterThan(-1);
    expect(calls.slice(begin)).toContain("ROLLBACK");
    expect(calls.some((call) => call.startsWith("INSERT INTO _migrations"))).toBe(false);
    expect(calls).not.toContain("COMMIT");
  });

  it("commits each migration together with its record", async () => {
    const { sql, calls } = fakeSql(() => false);
    await applyMigrations(sql);
    const inserts = calls.filter((call) => call.startsWith("INSERT INTO _migrations"));
    expect(inserts.length).toBeGreaterThan(0);
    expect(calls.filter((call) => call === "BEGIN")).toHaveLength(inserts.length);
    expect(calls.filter((call) => call === "COMMIT")).toHaveLength(inserts.length);
    // The record is written before the commit.
    expect(calls.indexOf(inserts[0])).toBeLessThan(calls.indexOf("COMMIT"));
  });
});

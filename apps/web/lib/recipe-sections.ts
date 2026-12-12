// Multi-part recipes (dough, filling, icing) tag ingredient rows and steps
// with a `section` name; rows without one belong to no section. These helpers
// group rows for display. Stored recipes keep flat lists, so everything that
// walks them (scaler, nutrition, shopping list) sees every section. See
// docs/specs/recipes/cookbook.md and docs/specs/recipes/video-recipes.md.

export type SectionGroup<T> = { section: string | null; rows: T[] };

// The row's section name, trimmed; null for none (missing, blank, not text).
export function sectionOf(row: unknown): string | null {
  if (!row || typeof row !== "object") return null;
  const section = (row as { section?: unknown }).section;
  return typeof section === "string" && section.trim() ? section.trim() : null;
}

// Rows grouped by section: rows with no section first (no heading), then each
// section in the order it first appears. Row order within a group is kept.
export function groupBySection<T>(rows: readonly T[]): SectionGroup<T>[] {
  const none: T[] = [];
  const named = new Map<string, T[]>();
  for (const row of rows) {
    const section = sectionOf(row);
    if (section === null) none.push(row);
    else named.set(section, [...(named.get(section) ?? []), row]);
  }
  const groups: SectionGroup<T>[] = none.length ? [{ section: null, rows: none }] : [];
  for (const [section, sectionRows] of named) groups.push({ section, rows: sectionRows });
  return groups;
}

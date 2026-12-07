// The job's error is shown to the user. Messages thrown on purpose (here and
// in @project/services) are plain Errors; anything else (database, storage,
// network: Prisma errors, RestError, TypeError) gets a generic message so raw
// errors never reach a client.
export function publicFailureMessage(error: unknown): string {
  return error instanceof Error && error.constructor === Error && error.message
    ? error.message
    : "Recipe extraction failed.";
}

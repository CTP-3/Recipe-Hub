// Shared bits of the shopping routes: the standard error body and JSON
// parsing. See docs/specs/recipes/shopping-list.md.
export function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

export const unauthenticated = () => errorResponse("UNAUTHENTICATED", "Authentication required.", 401);

// The parsed body, or undefined when it is not JSON.
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

// Builds the URL of a USDA nutrition endpoint on the Python extraction
// service. (The worker calls /extract and /extract-link through
// packages/services.)

type RecipeServiceEndpoint = "nutrition/search" | `nutrition/foods/${number}`;

// Endpoint suffixes that may already be on RECIPE_SERVICE_URL (shared with the
// worker) and are replaced.
const KNOWN_ENDPOINT_SUFFIXES = [
  "/extract",
  "/extract-link",
  "/nutrition/search",
];

// True when the configured URL already ends in one of the endpoints.
function hasKnownEndpoint(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "");
  return (
    KNOWN_ENDPOINT_SUFFIXES.some((suffix) => normalized.endsWith(suffix)) ||
    /\/nutrition\/foods\/\d+$/.test(normalized)
  );
}

// Takes RECIPE_SERVICE_URL (default http://127.0.0.1:8001), drops any known
// endpoint already on it, and appends the requested endpoint.
export function recipeServiceUrl(endpoint: RecipeServiceEndpoint): URL {
  const serviceUrl = new URL(
    process.env.RECIPE_SERVICE_URL ?? "http://127.0.0.1:8001",
  );
  const pathname = serviceUrl.pathname.replace(/\/+$/, "");
  const basePath = hasKnownEndpoint(pathname)
    ? pathname.replace(
        /\/(?:extract|extract-link|nutrition\/search|nutrition\/foods\/\d+)$/,
        "",
      )
    : pathname;

  serviceUrl.pathname = `${basePath}/${endpoint}`.replace(/\/+/g, "/");
  return serviceUrl;
}

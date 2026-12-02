type RecipeServiceEndpoint =
  | "extract"
  | "extract-link"
  | "nutrition/search"
  | `nutrition/foods/${number}`;

const KNOWN_ENDPOINT_SUFFIXES = [
  "/extract",
  "/extract-link",
  "/nutrition/search",
];

function hasKnownEndpoint(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "");
  return (
    KNOWN_ENDPOINT_SUFFIXES.some((suffix) => normalized.endsWith(suffix)) ||
    /\/nutrition\/foods\/\d+$/.test(normalized)
  );
}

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

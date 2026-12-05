// Builds the URL of an endpoint on the Python extraction service. Used by the
// direct /extract and /extract-link routes.

type RecipeServiceEndpoint = "extract" | "extract-link";

// Takes RECIPE_SERVICE_URL (default http://127.0.0.1:8001), drops any
// /extract suffix already on it, and appends the requested endpoint.
export function recipeServiceUrl(endpoint: RecipeServiceEndpoint): URL {
  const serviceUrl = new URL(
    process.env.RECIPE_SERVICE_URL ?? "http://127.0.0.1:8001",
  );
  const pathname = serviceUrl.pathname.replace(/\/+$/, "");
  const endpointIndex = pathname.lastIndexOf("/extract");
  const hasEndpoint =
    endpointIndex >= 0 &&
    (pathname.slice(endpointIndex) === "/extract" ||
      pathname.slice(endpointIndex) === "/extract-link");
  const basePath = hasEndpoint ? pathname.slice(0, endpointIndex) : pathname;

  serviceUrl.pathname = `${basePath}/${endpoint}`;
  return serviceUrl;
}

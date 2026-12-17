import { accessToken, env, isSameOrigin, problem } from "@/lib/server/auth";

/** Passes requests to the API with the token from the cookie. The browser talks only to this site. */
async function forward(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  if (request.method !== "GET" && !isSameOrigin(request))
    return problem(403, "forbidden", "This request did not come from this site.");

  const { path } = await params;
  if (path.some((part) => !/^[\w-]+$/.test(part))) return problem(404, "not_found", "Not found.");

  try {
    const token = await accessToken();
    if (!token) return problem(401, "unauthenticated", "Please sign in again.");

    const key = request.headers.get("idempotency-key");
    const body = request.method === "GET" ? undefined : await request.arrayBuffer();
    const response = await fetch(`${env("API_URL")}/v1/${path.join("/")}${new URL(request.url).search}`, {
      method: request.method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    return new Response(response.status === 204 ? null : response.body, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("api proxy:", error instanceof Error ? error.message : "unknown error");
    return problem(503, "unavailable", "The service cannot be reached right now. Please try again.");
  }
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };

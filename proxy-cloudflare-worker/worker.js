const CURSEFORGE_API_BASE = "https://api.curseforge.com";

// Allowlist estricta de los endpoints del contrato de Nebula Launcher.
const ALLOWED_ROUTES = [
  /^\/v1\/mods\/search$/,
  /^\/v1\/mods\/\d+\/files$/,
  /^\/v1\/mods\/\d+\/files\/\d+$/,
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function jsonError(status, message) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET") {
      return jsonError(405, "Solo se permiten peticiones GET.");
    }
    if (!env.CURSEFORGE_API_KEY) {
      return jsonError(
        503,
        "Proxy sin configurar: falta el secret CURSEFORGE_API_KEY en el Worker."
      );
    }

    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return new Response(
        JSON.stringify({ ok: true, service: "nebula-curseforge-proxy" }),
        { status: 200, headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
      );
    }

    const allowed = ALLOWED_ROUTES.some((rx) => rx.test(url.pathname));
    if (!allowed) {
      return jsonError(404, `Ruta no permitida en proxy: ${url.pathname}`);
    }

    const upstreamUrl = new URL(url.pathname + url.search, CURSEFORGE_API_BASE);
    if (url.pathname === "/v1/mods/search" && !upstreamUrl.searchParams.has("gameId")) {
      upstreamUrl.searchParams.set("gameId", "432");
    }

    const upstreamResp = await fetch(upstreamUrl.toString(), {
      method: "GET",
      headers: {
        "x-api-key": env.CURSEFORGE_API_KEY,
        Accept: "application/json",
        "User-Agent": "NebulaLauncher-CF-Proxy/1.0",
      },
    });

    const body = await upstreamResp.arrayBuffer();
    return new Response(body, {
      status: upstreamResp.status,
      headers: {
        "Content-Type": upstreamResp.headers.get("Content-Type") || "application/json",
        "Cache-Control": "public, max-age=120",
        ...CORS_HEADERS,
      },
    });
  },
};

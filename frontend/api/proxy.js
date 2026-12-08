import https from "node:https";
import tls from "node:tls";

const BACKEND_HOST = "ganespace.dockhosting.cloud";
const BACKEND_IP = "185.250.36.191";

const ALLOWED_SCOPES = {
  api: "apiPath",
  sanctum: "sanctumPath",
  storage: "storagePath",
};

const ALLOWED_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export const config = {
  api: {
    bodyParser: false,
  },
};

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });

  response.end(JSON.stringify(data));
}

function resolveTarget(request) {
  const requestUrl = new URL(
    request.url || "/",
    "https://gane-space.vercel.app"
  );

  const scope = requestUrl.searchParams.get("__gs_scope");
  const pathParameter = ALLOWED_SCOPES[scope];

  if (!pathParameter) {
    return null;
  }

  const rawPath = requestUrl.searchParams.get(pathParameter) || "";
  const normalizedPath = rawPath.replace(/^\/+/, "");

  const segments = normalizedPath.split("/");

  if (
    segments.some(
      (segment) =>
        segment === "." ||
        segment === ".." ||
        segment.includes("\\") ||
        segment.includes("\0")
    )
  ) {
    return null;
  }

  const encodedPath = segments
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");

  const targetPath = encodedPath
    ? `/${scope}/${encodedPath}`
    : `/${scope}`;

  const target = new URL(`https://${BACKEND_HOST}${targetPath}`);

  for (const [key, value] of requestUrl.searchParams.entries()) {
    if (key === "__gs_scope" || key === pathParameter) {
      continue;
    }

    target.searchParams.append(key, value);
  }

  return target;
}

function buildRequestHeaders(incomingHeaders) {
  const headers = {};

  for (const [name, value] of Object.entries(incomingHeaders)) {
    const key = name.toLowerCase();

    if (
      value === undefined ||
      key === "host" ||
      HOP_BY_HOP_HEADERS.has(key)
    ) {
      continue;
    }

    headers[key] = value;
  }

  headers.host = BACKEND_HOST;

  headers["x-forwarded-host"] =
    incomingHeaders["x-forwarded-host"] ||
    incomingHeaders.host ||
    "";

  headers["x-forwarded-proto"] = "https";

  return headers;
}

function buildResponseHeaders(upstreamHeaders) {
  const headers = { ...upstreamHeaders };

  for (const name of HOP_BY_HOP_HEADERS) {
    delete headers[name];
  }

  return headers;
}

export default function handler(request, response) {
  const method = (request.method || "GET").toUpperCase();

  if (!ALLOWED_METHODS.has(method)) {
    response.setHeader("Allow", [...ALLOWED_METHODS].join(", "));

    return sendJson(response, 405, {
      message: "Metode HTTP tidak diizinkan.",
    });
  }

  const target = resolveTarget(request);

  if (!target) {
    return sendJson(response, 400, {
      message: "Rute proxy tidak valid.",
    });
  }

  if (
    target.pathname.startsWith("/storage/") &&
    !["GET", "HEAD"].includes(method)
  ) {
    return sendJson(response, 405, {
      message: "Metode penyimpanan tidak diizinkan.",
    });
  }

  const upstreamRequest = https.request(
    {
      hostname: BACKEND_IP,
      port: 443,
      method,
      path: `${target.pathname}${target.search}`,
      headers: buildRequestHeaders(request.headers),
      servername: BACKEND_HOST,
      rejectUnauthorized: true,
      checkServerIdentity: (_hostname, certificate) =>
        tls.checkServerIdentity(BACKEND_HOST, certificate),
    },
    (upstreamResponse) => {
      response.writeHead(
        upstreamResponse.statusCode || 502,
        buildResponseHeaders(upstreamResponse.headers)
      );

      upstreamResponse.pipe(response);
    }
  );

  upstreamRequest.setTimeout(55000, () => {
    upstreamRequest.destroy(
      new Error("Backend request timed out.")
    );
  });

  upstreamRequest.on("error", (error) => {
    console.error(
      "[GaneSpace Proxy]",
      method,
      target.pathname,
      error.message
    );

    if (!response.headersSent) {
      sendJson(response, 502, {
        message: "Backend GaneSpace tidak dapat dijangkau.",
      });
    } else {
      response.destroy();
    }
  });

  request.on("aborted", () => {
    upstreamRequest.destroy();
  });

  response.on("close", () => {
    if (!response.writableEnded) {
      upstreamRequest.destroy();
    }
  });

  request.pipe(upstreamRequest);
}
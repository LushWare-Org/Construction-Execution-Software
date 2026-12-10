import http from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.GATEWAY_PORT ?? 8080);
const AUTH = `http://127.0.0.1:${process.env.AUTH_PORT ?? 4000}`;
const INTERNAL_TOKEN = process.env.INTERNAL_SERVICE_TOKEN;

const SERVICES = [{ prefix: "/api/projects", target: `http://127.0.0.1:${process.env.PROJECTS_PORT ?? 4001}` }];

if (!INTERNAL_TOKEN) {
  console.error("Set INTERNAL_SERVICE_TOKEN in .env");
  process.exit(1);
}

const INTERNAL_HEADERS = ["x-internal-token", "x-user-id", "x-user-role"];

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function forward(req, res, target, path, extraHeaders = {}) {
  const headers = { ...req.headers };
  for (const name of INTERNAL_HEADERS) delete headers[name];
  Object.assign(headers, extraHeaders, {
    "x-forwarded-for": req.socket.remoteAddress ?? "",
    "x-forwarded-proto": "http"
  });

  const upstream = http.request(`${target}${path}`, { method: req.method, headers }, (upstreamRes) => {
    res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
    upstreamRes.pipe(res);
  });
  upstream.on("error", (error) => {
    console.error({ requestId: req.headers["x-request-id"], method: req.method, url: req.url, target, error: error.message }, "Upstream service request failed");
    if (!res.headersSent) sendJson(res, 502, { error: `Service not reachable at ${target}. Is it running?` });
    else res.destroy();
  });
  req.pipe(upstream);
}

function verify(req) {
  return new Promise((resolve) => {
    const check = http.request(
      `${AUTH}/verify`,
      {
        method: "GET",
        headers: {
          ...(req.headers.cookie ? { cookie: req.headers.cookie } : {}),
          ...(req.headers.authorization ? { authorization: req.headers.authorization } : {})
        }
      },
      (checkRes) => {
        checkRes.resume();
        resolve(checkRes.statusCode === 204
          ? { id: checkRes.headers["x-user-id"], role: checkRes.headers["x-user-role"] }
          : null);
      }
    );
    check.on("error", () => resolve(undefined));
    check.end();
  });
}

const server = http.createServer(async (req, res) => {
  const url = req.url ?? "/";
  req.headers["x-request-id"] = req.headers["x-request-id"] || randomUUID();
  res.on("finish", () => {
    const isExpectedAnonymousSessionCheck = req.method === "GET" && url === "/api/auth/session" && res.statusCode === 401;
    if (res.statusCode >= 400 && !isExpectedAnonymousSessionCheck) {
      console.warn({ requestId: req.headers["x-request-id"], method: req.method, url, statusCode: res.statusCode }, "Gateway request returned an error");
    }
  });

  if (url === "/health") return sendJson(res, 200, { status: "ok", service: "dev-gateway" });

  if (url.startsWith("/api/auth/")) {
    return forward(req, res, AUTH, url.slice("/api/auth".length));
  }

  const service = SERVICES.find(({ prefix }) => url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`));
  if (service) {
    const user = await verify(req);
    if (user === undefined) return sendJson(res, 502, { error: `auth-service not reachable at ${AUTH}. Is it running?` });
    if (!user) return sendJson(res, 401, { error: "Invalid or missing token" });
    return forward(req, res, service.target, url.slice("/api".length), {
      "x-internal-token": INTERNAL_TOKEN,
      "x-user-id": user.id,
      "x-user-role": user.role
    });
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => console.log(`Dev gateway on http://localhost:${PORT}`));

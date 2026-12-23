import { readFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
const registry = JSON.parse(readFileSync(new URL("services.json", root), "utf8"));
const portOf = (service) => Number(process.env[`${service.name.toUpperCase()}_PORT`] ?? service.port);

async function waitForHealth(service, timeoutMs = 180_000) {
  const url = `http://127.0.0.1:${portOf(service)}/health`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${service.name}-service did not become healthy at ${url}`);
}

process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

try {
  for (const service of registry.services) {
    process.env[`${service.name.toUpperCase()}_HOST`] ??= "127.0.0.1";
    await import(new URL(`Services/${service.name}-service/dist/index.js`, root).href);
  }
  await Promise.all(registry.services.map((service) => waitForHealth(service)));
  await import(new URL("scripts/dev-gateway.mjs", root).href);
} catch (error) {
  console.error(error);
  process.exit(1);
}

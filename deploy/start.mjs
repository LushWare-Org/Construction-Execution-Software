import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const registry = JSON.parse(readFileSync(new URL("../services.json", import.meta.url), "utf8"));
const portOf = (service) => Number(process.env[`${service.name.toUpperCase()}_PORT`] ?? service.port);

const children = new Set();
let stopping = false;

function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 5000).unref();
  if (children.size === 0) process.exit(code);
}

function run(name, script, cwd) {
  const child = spawn(process.execPath, [script], { cwd, env: process.env, stdio: "inherit" });
  children.add(child);
  child.on("exit", (code, signal) => {
    children.delete(child);
    if (!stopping) {
      console.error(`${name} exited (code ${code}, signal ${signal}); stopping container`);
      stopAll(1);
    } else if (children.size === 0) process.exit(0);
  });
}

async function waitForHealth(service, timeoutMs = 60_000) {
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

process.on("SIGTERM", () => stopAll(0));
process.on("SIGINT", () => stopAll(0));

for (const service of registry.services) {
  const dir = `${root}Services/${service.name}-service`;
  run(`${service.name}-service`, `${dir}/dist/index.js`, dir);
}

try {
  await Promise.all(registry.services.map((service) => waitForHealth(service)));
} catch (error) {
  console.error(error.message);
  stopAll(1);
}

if (!stopping) run("gateway", `${root}scripts/dev-gateway.mjs`, root);

import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";
import { describe, it } from "node:test";
import {
  generateViteConfig,
  PACKAGE_JSON_VITE,
  TSCONFIG_JSON_VITE,
} from "../src/generate/app.js";

const RUN_SMOKE = process.env.DITTO_RUN_FAMASI_SMOKE === "1";
const ROUTES = [
  "/",
  "/dispensary",
  "/pharmacy-service-directory/advantage-health-africa",
] as const;

describe("Famasi-shaped Vite route smoke", { skip: !RUN_SMOKE }, () => {
  it("loads root and nested routes through Vite dev and production preview", async () => {
    const appDir = mkdtempSync(join(tmpdir(), "ditto-famasi-vite-smoke-"));
    try {
      writeFixtureApp(appDir);
      await run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], appDir);
      await withViteServer(appDir, ["run", "dev", "--", "--host", "127.0.0.1"], async (origin) => {
        await assertRoutes(origin);
      });
      await run("npm", ["run", "build"], appDir);
      await withViteServer(appDir, ["run", "start", "--", "--host", "127.0.0.1"], async (origin) => {
        await assertRoutes(origin);
      });
    } finally {
      rmSync(appDir, { recursive: true, force: true });
    }
  });
});

function writeFixtureApp(appDir: string) {
  writeFileSync(join(appDir, "package.json"), PACKAGE_JSON_VITE);
  writeFileSync(join(appDir, "tsconfig.json"), TSCONFIG_JSON_VITE);
  writeFileSync(
    join(appDir, "vite.config.ts"),
    generateViteConfig([
      { name: "home", html: "index.html" },
      { name: "dispensary", html: "dispensary/index.html" },
      {
        name: "pharmacy-service-directory-advantage-health-africa",
        html: "pharmacy-service-directory/advantage-health-africa/index.html",
      },
    ]),
  );
  for (const route of ROUTES) {
    const htmlPath = route === "/" ? "index.html" : `${route.slice(1)}/index.html`;
    const absolute = join(appDir, htmlPath);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(
      absolute,
      `<!doctype html><html><body><main data-route="${route}">${route}</main></body></html>\n`,
    );
  }
}

async function assertRoutes(origin: string) {
  for (const route of ROUTES) {
    const exact = await fetch(`${origin}${route}`, { redirect: "manual" });
    if (route === "/") {
      assert.equal(exact.status, 200, `${route} loads`);
      assert.match(await exact.text(), new RegExp(`data-route="${route}"`));
      continue;
    }
    assert.equal(exact.status, 302, `${route} redirects to trailing slash`);
    assert.equal(exact.headers.get("location"), `${route}/`);

    const slash = await fetch(`${origin}${route}/`);
    assert.equal(slash.status, 200, `${route}/ loads`);
    assert.match(await slash.text(), new RegExp(`data-route="${route}"`));
  }
}

async function withViteServer(
  cwd: string,
  args: string[],
  fn: (origin: string) => Promise<void>,
) {
  const port = await freePort();
  const child = spawn("npm", [...args, "--port", String(port), "--strictPort"], {
    cwd,
    env: { ...process.env, BROWSER: "none" },
    stdio: "pipe",
  });
  try {
    await waitForServer(`http://127.0.0.1:${port}/`);
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    child.kill();
    await once(child, "exit").catch(() => undefined);
  }
}

async function waitForServer(origin: string) {
  const started = Date.now();
  let lastError: unknown;
  while (Date.now() - started < 20_000) {
    try {
      await fetch(origin, { redirect: "manual" });
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw lastError ?? new Error(`Timed out waiting for ${origin}`);
}

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;
  server.close();
  await once(server, "close");
  return port;
}

async function run(command: string, args: string[], cwd: string) {
  const child = spawn(command, args, { cwd, stdio: "pipe" });
  const [code] = (await once(child, "exit")) as [number | null];
  assert.equal(code, 0, `${command} ${args.join(" ")} exited with ${code}`);
}

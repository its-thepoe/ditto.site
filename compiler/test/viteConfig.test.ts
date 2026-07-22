import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ts from "typescript";
import { generateViteConfig } from "../src/generate/app.js";

describe("generateViteConfig route redirects", () => {
  it("emits parseable TypeScript and redirects extensionless nested routes to trailing slash", () => {
    const source = generateViteConfig([
      { name: "home", html: "index.html" },
      { name: "dispensary", html: "dispensary/index.html" },
      {
        name: "pharmacy-service-directory-advantage-health-africa",
        html: "pharmacy-service-directory/advantage-health-africa/index.html",
      },
    ]);
    const parsed = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    });

    assert.deepEqual(parsed.diagnostics ?? [], []);
    assert.match(source, /routes\.has\(url\.pathname\)/);
    assert.match(source, /"\/dispensary"/);
    assert.match(source, /"\/pharmacy-service-directory\/advantage-health-africa"/);
    assert.doesNotMatch(source, /"\/pharmacy-service-directory-advantage-health-africa"/);
    assert.match(source, /res\.setHeader\("Location", url\.pathname \+ "\/"\)/);
    assert.ok(!source.includes("`${url.pathname}/`"));
  });
});

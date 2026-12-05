import { test } from "node:test";
import assert from "node:assert/strict";
import { pageModule } from "./page-modules.ts";

const load = async (path: string): Promise<Record<string, unknown>> => {
  const code = pageModule(path);
  assert.ok(code, path);
  return (await import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  )) as Record<string, unknown>;
};

// why: the browser cannot load another file's code from a stripped module, so a runtime import would break the page.
test("the page modules import no code and run on their own", async () => {
  for (const path of ["/chart.js", "/hotkey.js", "/mic-sync.js"])
    assert.doesNotMatch(
      pageModule(path) ?? "",
      /^\s*(import|export \*)\b.*from/m,
    );
  const chart = await load("/chart.js");
  const createDrill = chart.createDrill as () => { prompts: unknown[] };
  assert.equal(createDrill().prompts.length, 64);
  const hotkey = await load("/hotkey.js");
  const matches = hotkey.matchesBrowserHotkey as (
    event: Record<string, unknown>,
    hotkey: string,
  ) => boolean;
  const f9 = {
    key: "F9",
    code: "F9",
    ctrlKey: true,
    altKey: false,
    shiftKey: false,
  };
  assert.equal(matches(f9, "Ctrl+F9"), true);
  assert.equal(matches(f9, "F9"), false);
  const micSync = await load("/mic-sync.js");
  assert.equal(typeof micSync.createMicSwitch, "function");
  assert.equal(typeof micSync.createLatestRunner, "function");
  assert.equal(typeof micSync.createPageCapture, "function");
});

test("only the shared modules are served, never other source files", () => {
  assert.equal(pageModule("/server.js"), null);
  assert.equal(pageModule("/config.js"), null);
  assert.equal(pageModule("/constructor"), null);
});

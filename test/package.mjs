import { pathToFileURL } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import {
  lookup,
  rtl,
  browserLocale,
  validTranslation,
} from "@elunir/autolingua";
import {
  batches,
  translateBatch,
  openAICompatible,
} from "@elunir/autolingua/node";
import { compileInterface } from "../dist/compiler.js";
const jsx =
  '<Page title="Welcome" actions={<button>Continue</button>}><p>{lesson.title}</p><div data-no-translate>Secret</div><input placeholder="Type here" value="Private"/><p>{`Hello ${student.name}`}</p><a href="/login">Sign in</a></Page>';
test("only built-in UI strings enter the catalog", () => {
  const keys = new Set();
  compileInterface(jsx, "view.tsx", keys);
  assert.deepEqual([...keys].sort(), [
    "Continue",
    "Hello {0}",
    "Sign in",
    "Type here",
    "Welcome",
  ]);
  const { code } = compileInterface(jsx, "view.tsx");
  for (const literal of [
    "{lesson.title}",
    "String(student.name)",
    'href="/login"',
    'value="Private"',
    '__autoLingua("Continue")',
  ])
    assert.ok(code.includes(literal));
});
test("skip code, implicit option values and raw blocks", () => {
  assert.equal(
    compileInterface(
      "<><code>abc</code><option>key</option><pre>text</pre></>",
      "A.jsx",
    ),
    undefined,
  );
});
test("fallback and literal substitution", () => {
  assert.equal(lookup({}, "constructor"), "constructor");
  assert.equal(
    lookup({ "Hello {0}": "Hola {0}" }, " Hello {0} ", ["$&"]),
    " Hola $& ",
  );
  assert.equal(lookup({}, "Hi {0}", ["A"]), "Hi A");
  assert.equal(browserLocale("es-MX,en;q=0.5", ["en", "es"], "en"), "es");
  assert.ok(rtl("ar"));
});
test("reject malformed outputs and changed amounts", async () => {
  for (const bad of ["Hola", "Hi {1}", "<b>{0}</b>"])
    assert.equal(validTranslation("Hello {0}", bad), false);
  assert.equal(validTranslation("Pay $50", "Paga €50"), false);
  assert.equal(validTranslation("Pay ₹500", "₹500 भरें"), true);
  assert.throws(() =>
    openAICompatible({ endpoint: "http://example.com", model: "test" }),
  );
  await assert.rejects(
    translateBatch(async () => ({ translations: [] }), { labels: ["A"] }),
  );
});
test("skip overrides and cap batches", () => {
  assert.deepEqual([...batches(["A", "B", "B"], { A: "Manual" })], [["B"]]);
  assert.deepEqual(
    [
      ...batches(
        Array.from({ length: 22 }, (_, i) => String(i)),
        {},
      ),
    ].map((x) => x.length),
    [20, 2],
  );
  assert.equal(
    [...batches(["a".repeat(1800), "b".repeat(1800)], {})].length,
    2,
  );
});
test("CLI, local HTTP model, review, reservations, and resume", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "autolingua-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (path, value) =>
    writeFileSync(join(cwd, path), JSON.stringify(value));
  const read = (path) => JSON.parse(readFileSync(join(cwd, path), "utf8"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/A.jsx"), jsx);
  write("autolingua.json", {
    languages: ["es", "fr"],
    dailyLimit: 1,
    inputPerMillion: 1,
  });
  const calls = [];
  const server = createServer(async (req, res) => {
    let s = "";
    for await (const part of req) s += part;
    const labels = JSON.parse(JSON.parse(s).messages[1].content);
    calls.push(labels);
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                translations: labels.map((x) => "ES " + x),
              }),
            },
          },
        ],
        usage: { prompt_tokens: 10 },
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const run = (cmd) =>
    promisify(execFile)(process.execPath, [resolve("dist/cli.js"), cmd], {
      cwd,
      env: {
        AUTOLINGUA_ENDPOINT: "http://127.0.0.1:" + server.address().port,
        AUTOLINGUA_MODEL: "demo",
      },
    });
  await run("extract");
  write("locales/es.json", { Welcome: "Manual" });
  await assert.rejects(run("translate"), { code: 2 });
  await assert.rejects(run("translate"), { code: 2 });
  assert.deepEqual(calls, [["Continue", "Hello {0}", "Sign in", "Type here"]]);
  assert.equal(read("locales/es.json").Welcome, "Manual");
  assert.equal(read(".autolingua/usage.json").cost, 0.00001);
  write("autolingua.json", { languages: ["es", "fr"], dailyLimit: 2 });
  await run("translate");
  await run("status");
  assert.equal(calls.length, 2);
  write("locales/catalog.json", ["Unreviewed"]);
  await assert.rejects(run("translate"), /Stale/);
});
test("Vite transforms a React app and renders translated markup", async (t) => {
  const { build } = await import("vite");
  const dir = mkdtempSync(resolve("test/fixture-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entry = join(dir, "App.jsx");
  writeFileSync(
    entry,
    `import React from 'react'
 import {setDictionary} from '@elunir/autolingua'
 import {renderToStaticMarkup} from 'react-dom/server'
 setDictionary({'Save':'Guardar','Hello {0}':'Hola {0}'})
 function App({name}){return <p title="Save">{\`Hello \${name}\`}</p>}
 export const html=renderToStaticMarkup(<App name="Ana"/>)
 `,
  );
  const { autoLingua } = await import("@elunir/autolingua/vite");
  await build({
    configFile: false,
    logLevel: "silent",
    plugins: [autoLingua({ dir })],
    build: {
      ssr: entry,
      outDir: join(dir, "dist"),
      rollupOptions: { external: ["@elunir/autolingua"] },
    },
  });
  const { html } = await import(pathToFileURL(join(dir, "dist/App.js")));
  assert.equal(html, '<p title="Guardar">Hola Ana</p>');
});
import { symlinkSync } from "node:fs";
test("invalid runtime values fall back to source text", () => {
  assert.equal(lookup({ a: null }, "a"), "a");
  assert.equal(lookup({}, "toString"), "toString");
});
test("refuse unsafe control characters and preserve valid punctuation", () => {
  for (const c of ["\u0000", "\u001b", "\u007f", "\u2067", "\u202e"])
    assert.equal(validTranslation("Pay", "Pagar" + c), false);
  assert.ok(validTranslation("Save 20%", "Ahorra 20%"));
});
test("oversized batches fail before contacting a provider", async () => {
  const fail = () => assert.fail("unexpected provider call");
  for (const labels of [[], Array(21).fill("A"), ["A".repeat(3501)]])
    await assert.rejects(translateBatch(fail, { labels }), /batch size/);
});
test("ignore only invalid results in mixed batches", async () => {
  const result = await translateBatch(
    async () => ({ translations: ["Hola", "Paga ₹99"], inputTokens: -1 }),
    { labels: ["Hello", "Pay ₹100"] },
  );
  assert.deepEqual(result.dictionary, { Hello: "Hola" });
  assert.equal(result.inputTokens, 0);
});
test("provider refuses redirects, oversize responses and malformed responses", async (t) => {
  let count = 0;
  const server = createServer((req, res) => {
    count++;
    if (req.url === "/redirect")
      res.writeHead(302, { Location: "/other" }).end();
    else if (req.url === "/large") res.end("x".repeat(1048577));
    else res.end("{}");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const call = (path) =>
    openAICompatible({
      endpoint: "http://127.0.0.1:" + server.address().port + path,
      model: "demo",
    })({ labels: ["A"], source: "en", locale: "es" });
  await assert.rejects(call("/redirect"), /fetch failed/);
  await assert.rejects(call("/large"), /1 MiB/);
  await assert.rejects(call("/empty"), /Invalid model/);
  assert.equal(count, 3);
});
test("CLI confines output and skips symlinked files", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "al-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "app");
  mkdirSync(join(cwd, "src"), { recursive: true });
  const save = (p, x) => writeFileSync(join(cwd, p), JSON.stringify(x));
  const run = (cmd) =>
    promisify(execFile)(process.execPath, [resolve("dist/cli.js"), cmd], {
      cwd,
    });
  save("autolingua.json", { languages: ["es"], out: "../external" });
  await assert.rejects(run("extract"), /outside project/);
  symlinkSync(root, join(cwd, "outside"), "dir");
  save("autolingua.json", { languages: ["es"], out: "outside/locales" });
  await assert.rejects(run("extract"), /Symbolic link/);
  save("autolingua.json", { languages: ["es"] });
  writeFileSync(join(root, "A.jsx"), "<p>Private</p>");
  symlinkSync(join(root, "A.jsx"), join(cwd, "src/A.jsx"));
  await run("extract");
  assert.deepEqual(
    JSON.parse(readFileSync(join(cwd, "locales/catalog.json"), "utf8")),
    [],
  );
  symlinkSync(join(root, "A.jsx"), join(cwd, "locales/es.json"));
  await assert.rejects(run("status"), /Symbolic link/);
});
test("CLI preserves an edit made during model generation and releases the lock", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "al-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/A.jsx"), "<p>Welcome</p>");
  const save = (p, x) => writeFileSync(join(cwd, p), JSON.stringify(x));
  save("autolingua.json", { languages: ["es"], dailyLimit: 1 });
  const server = createServer((req, res) => {
    save("locales/es.json", { Welcome: "Manual" });
    res.end(
      JSON.stringify({
        choices: [
          { message: { content: JSON.stringify({ translations: ["AI"] }) } },
        ],
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const run = (cmd) =>
    promisify(execFile)(process.execPath, [resolve("dist/cli.js"), cmd], {
      cwd,
      env: {
        AUTOLINGUA_ENDPOINT: "http://127.0.0.1:" + server.address().port,
        AUTOLINGUA_MODEL: "demo",
      },
    });
  await run("extract");
  await assert.rejects(run("translate"), /Dictionary changed/);
  await run("translate");
  assert.deepEqual(
    JSON.parse(readFileSync(join(cwd, "locales/es.json"), "utf8")),
    { Welcome: "Manual" },
  );
});

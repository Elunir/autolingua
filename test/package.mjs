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

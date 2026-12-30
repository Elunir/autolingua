#!/usr/bin/env node
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  existsSync,
} from "node:fs";
import { projectPath } from "./paths.js";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { extract, batches, translateBatch, openAICompatible } from "./node.js";
import { validTranslation, type Dictionary } from "./index.js";

function read(file: string, fallback?: unknown) {
  projectPath(file);
  if (!existsSync(file) && fallback !== undefined) return fallback;
  return JSON.parse(readFileSync(file, "utf8"));
}
function save(file: string, data: unknown) {
  projectPath(file);
  const tmp = file + "." + randomUUID();
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  renameSync(tmp, file);
}
function price(n = 0) {
  if (!Number.isFinite(n) || n < 0) throw Error("Invalid price");
  return n;
}
async function main() {
  const command = process.argv[2];
  if (!["extract", "translate", "status"].includes(command)) {
    console.log(
      "autolingua extract | translate | status  (reads autolingua.json)",
    );
    if (command && !["--help", "-h"].includes(command)) process.exitCode = 1;
    return;
  }
  const {
    dir = "src",
    out = "locales",
    source = "en",
    languages,
    dailyLimit = 0,
    inputPerMillion,
    outputPerMillion,
  } = read("autolingua.json");
  if (
    !Array.isArray(languages) ||
    !languages.length ||
    ![source, ...languages].every(
      (x) =>
        typeof x === "string" &&
        /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(x) &&
        Intl.getCanonicalLocales(x).length,
    ) ||
    !Number.isSafeInteger(dailyLimit) ||
    dailyLimit < 0
  )
    throw Error("Check languages, source and dailyLimit");
  projectPath(dir);
  projectPath(out);
  projectPath(".autolingua");
  if (command === "extract") mkdirSync(out, { recursive: true });
  const catalog = join(out, "catalog.json");
  if (command === "extract") {
    const keys = extract(dir);
    save(catalog, keys);
    console.log(keys.length, "labels written to", catalog);
    return;
  }
  const keys: string[] = read(catalog);
  if (
    !Array.isArray(keys) ||
    !keys.every(
      (key) => typeof key === "string" && key.trim() && key.length <= 1600,
    )
  )
    throw Error("Invalid catalog");
  const translating = command === "translate";
  const usageFile = ".autolingua/usage.json";
  const lock = ".autolingua/translate.lock";
  if (translating) {
    const known = new Set(extract(dir));
    if (keys.some((k) => !known.has(k)))
      throw Error("Stale or unknown labels. Refresh and review the catalog.");
    mkdirSync(".autolingua", { recursive: true });
    writeFileSync(lock, String(process.pid), { flag: "wx" });
  }
  try {
    if (translating && !existsSync(out))
      throw Error("Missing output directory");
    const usage = read(usageFile, {
      day: "",
      calls: 0,
      input: 0,
      output: 0,
      cost: 0,
    });
    if (
      !Number.isSafeInteger(usage.calls) ||
      usage.calls < 0 ||
      typeof usage.day !== "string" ||
      ![usage.input, usage.output, usage.cost].every(
        (n) => Number.isFinite(n) && n >= 0,
      )
    )
      throw Error("Invalid usage file");
    const day = () => new Date().toISOString().slice(0, 10);
    const reset = () => {
      if (usage.day !== day()) {
        usage.day = day();
        usage.calls = 0;
      }
    };
    reset();
    const input = price(inputPerMillion),
      output = price(outputPerMillion);
    for (const locale of new Set<string>(languages)) {
      if (locale === source) continue;
      const path = join(out, locale + ".json");
      const words: Dictionary = read(path, {});
      if (
        !words ||
        typeof words !== "object" ||
        Array.isArray(words) ||
        Object.entries(words).some(([k, v]) => !validTranslation(k, v))
      )
        throw Error("Invalid translations in " + path);
      if (translating) {
        for (const labels of batches(keys, words)) {
          reset();
          if (usage.calls >= dailyLimit) break;
          const env = process.env;
          if (!env.AUTOLINGUA_ENDPOINT || !env.AUTOLINGUA_MODEL)
            throw Error("Set AUTOLINGUA_ENDPOINT and AUTOLINGUA_MODEL");
          const provider = openAICompatible({
            endpoint: env.AUTOLINGUA_ENDPOINT,
            model: env.AUTOLINGUA_MODEL,
            apiKey: env.AUTOLINGUA_API_KEY,
          });
          usage.calls++;
          save(usageFile, usage);
          const previous = JSON.stringify(words);
          const result = await translateBatch(provider, {
            labels,
            source,
            locale,
          });
          usage.input += result.inputTokens;
          usage.output += result.outputTokens;
          usage.cost +=
            (input * result.inputTokens + output * result.outputTokens) / 1e6;
          save(usageFile, usage);
          if (JSON.stringify(read(path, {})) !== previous)
            throw Error(
              "Dictionary changed during translation. Retry to preserve edits.",
            );
          for (const [key, value] of Object.entries(result.dictionary))
            Object.defineProperty(words, key, {
              value,
              enumerable: true,
              configurable: true,
            });
          save(path, words);
        }
      }
      const covered = keys.filter((key) => Object.hasOwn(words, key)).length;
      console.log(locale, covered + "/" + keys.length);
      if (covered < keys.length) process.exitCode = 2;
    }
    console.log(
      "UTC reservations today / cumulative token usage and estimated cost",
      usage,
    );
  } finally {
    if (translating) unlinkSync(lock);
  }
}
main().catch((error) => {
  console.error(
    error instanceof SyntaxError
      ? "Invalid JSON in project files or model response"
      : error.message,
  );
  process.exitCode = 1;
});

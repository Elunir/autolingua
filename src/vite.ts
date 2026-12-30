import type { Plugin } from "vite";
import { resolve, sep } from "node:path";
import { compileInterface } from "./compiler.js";
export function autoLingua({ dir = "src" }: { dir?: string } = {}): Plugin {
  let base = "";
  return {
    name: "autolingua",
    enforce: "pre",
    configResolved(config) {
      base = resolve(config.root, dir) + sep;
    },
    transform(code, id) {
      const [file, query] = id.split("?");
      if (query && /(?:^|&)(raw|url|worker)\b/.test(query)) return;
      if (!resolve(file).startsWith(base) || !isComponent(file)) return;
      return compileInterface(code, file);
    },
  };
}
export function isComponent(file: string) {
  return (
    /\.[jt]sx$/.test(file) &&
    !/(?:^|[\\/])(?:node_modules|dist|\.git)[\\/]|\.(?:spec|test|stories)\./.test(
      file,
    )
  );
}

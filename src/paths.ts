import { lstatSync } from "node:fs";
import { resolve, relative, sep, isAbsolute } from "node:path";

// CLI paths are project-relative. Reject links in every existing component.
export function projectPath(name: string) {
  if (typeof name !== "string" || !name.trim() || isAbsolute(name))
    throw Error("Expected a relative project path");
  const root = process.cwd();
  const local = relative(root, resolve(root, name));
  if (isAbsolute(local) || local.split(sep).includes(".."))
    throw Error("Path outside project");
  let path = root;
  for (const part of local.split(sep)) {
    path = resolve(path, part);
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error("Symbolic link in project path");
  }
  return path;
}

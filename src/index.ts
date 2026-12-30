export function rtl(code: string) {
  return /^(ar|ur|he|fa|ps|sd|yi|dv|ku-Arab)(-|$)/i.test(code);
}
export function lookup(
  dictionary: Record<string, string>,
  value: string,
  args?: string[],
) {
  const key = value.trim();
  const result =
    key && Object.hasOwn(dictionary, key) && typeof dictionary[key] === "string"
      ? value.replace(key, () => dictionary[key])
      : value;
  return args
    ? result.replace(/\{(\d+)\}/g, (match, i) => args[Number(i)] ?? match)
    : result;
}
export function validTranslation(
  original: string,
  translated: unknown,
): translated is string {
  if (
    typeof translated !== "string" ||
    !translated.trim() ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2066-\u2069]/.test(
      translated,
    ) ||
    translated.length > Math.max(140, original.length * 6) ||
    /[<>\u202a-\u202e]/.test(translated) ||
    /^[=+@]/.test(translated.trim())
  )
    return false;
  const tokens = (s: string) =>
    JSON.stringify(
      (s.match(/\{\d+\}|\d+(?:[.,]\d+)*|\p{Sc}|%/gu) ?? []).sort(),
    );
  return tokens(original) === tokens(translated);
}
export function browserLocale(
  header: string,
  enabled: string[],
  fallback: string,
) {
  const prefs = header
    .slice(0, 1024)
    .split(",")
    .map((item) => {
      const [tag, q = "1"] = item.trim().split(/;\s*q=/);
      return { tag: tag.toLowerCase(), q: Number(q) };
    })
    .filter((l) => l.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of prefs) {
    const match =
      enabled.find((c) => c.toLowerCase() === tag) ??
      enabled.find((c) => c === tag.split("-")[0]);
    if (match) return match;
  }
  return enabled.includes(fallback) ? fallback : "en";
}

export type Dictionary = Record<string, string>;
export function createTranslator(dictionary: Dictionary = {}) {
  return (text: string, args?: string[]) => lookup(dictionary, text, args);
}
let translate = createTranslator();
export function setDictionary(dictionary: Dictionary) {
  translate = createTranslator(dictionary);
}
export function t(text: string, args?: string[]) {
  return translate(text, args);
}

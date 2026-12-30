import ts from "typescript";
import MagicString from "magic-string";
const visible =
  /^(aria-label|aria-description|placeholder|alt|title|description|subtitle|heading|label|caption|hint|empty|helperText|tooltip|actionLabel|cancelLabel|confirmLabel|eyebrow|summary|detail|headline|intro|question|answer|message|reason|help|buttonLabel|copy|error|action_label|emptyText|errorMessage|successMessage)$/;
function eligible(s: string) {
  return (
    s.length > 0 &&
    s.length <= 1600 &&
    /\p{L}/u.test(s) &&
    !/^(?:https?:|mailto:|\/|#)|[<>]|\b\S+@\S+|\$\{/.test(s)
  );
}
function jsxText(s: string) {
  const lines = s.split(/\r\n|\r|\n/);
  return lines
    .map((l, i) => {
      let v = l.replace(/\t/g, " ");
      if (i) v = v.trimStart();
      if (i < lines.length - 1) v = v.trimEnd();
      return v;
    })
    .filter(Boolean)
    .join(" ");
}
export function compileInterface(
  source: string,
  file: string,
  collect?: Set<string>,
) {
  const jsx = /\.[jt]sx$/.test(file);
  let alias = "__autoLingua";
  while (source.includes(alias)) alias += "_";
  const root = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    jsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const edits: { start: number; end: number; value: string }[] = [];
  function put(n: ts.Node, value: string) {
    if (jsx && !collect)
      edits.push({ start: n.getStart(root), end: n.end, value });
  }
  function literal(n: ts.Node, text: string, wrapper = false) {
    const key = text.trim();
    if (!eligible(key) || (text.includes("&") && /&#?\w+;/.test(text))) return;
    collect?.add(key);
    const expr = alias + "(" + JSON.stringify(text) + ")";
    put(n, wrapper ? "{" + expr + "}" : expr);
  }
  function expression(n: ts.Expression) {
    if (ts.isStringLiteralLike(n)) literal(n, n.text);
    else if (ts.isConditionalExpression(n)) {
      expression(n.whenTrue);
      expression(n.whenFalse);
    } else if (ts.isParenthesizedExpression(n)) expression(n.expression);
    else if (
      ts.isBinaryExpression(n) &&
      [
        ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.AmpersandAmpersandToken,
      ].includes(n.operatorToken.kind)
    )
      expression(n.right);
    else if (
      ts.isTemplateExpression(n) &&
      !n.templateSpans.some((s) => s.expression.getText(root).includes("<"))
    ) {
      let pattern = n.head.text;
      const values = n.templateSpans.map((span, i) => {
        pattern += "{" + i + "}" + span.literal.text;
        return "String(" + span.expression.getText(root) + ")";
      });
      if (
        eligible(pattern) &&
        ![n.head.text, ...n.templateSpans.map((s) => s.literal.text)].some(
          (v) => /\{\d+\}/.test(v),
        )
      ) {
        collect?.add(pattern.trim());
        put(
          n,
          alias +
            "(" +
            JSON.stringify(pattern) +
            ",[" +
            values.join(",") +
            "])",
        );
      }
    }
  }
  function walk(n: ts.Node) {
    if (
      ts.isJsxSelfClosingElement(n) &&
      n.attributes.properties.some(
        (a) =>
          ts.isJsxAttribute(a) && a.name.getText(root) === "data-no-translate",
      )
    )
      return;
    if (ts.isJsxElement(n)) {
      const tag = n.openingElement.tagName.getText(root);
      if (
        ["script", "style", "code", "pre", "textarea", "Trans"].includes(tag) ||
        n.openingElement.attributes.properties.some(
          (a) =>
            ts.isJsxAttribute(a) &&
            a.name.getText(root) === "data-no-translate",
        )
      )
        return;
      if (
        tag === "option" &&
        !n.openingElement.attributes.properties.some(
          (a) => ts.isJsxAttribute(a) && a.name.getText(root) === "value",
        )
      )
        return;
    }
    if (ts.isJsxText(n)) {
      const text = jsxText(n.text);
      if (eligible(text.trim()) && !/&#?\w+;/.test(text)) {
        collect?.add(text.trim());
        if (!collect)
          edits.push({
            start: n.pos,
            end: n.end,
            value: "{" + alias + "(" + JSON.stringify(text) + ")}",
          });
      }
      return;
    }
    if (ts.isJsxAttribute(n)) {
      if (n.initializer && visible.test(n.name.getText(root))) {
        if (ts.isStringLiteral(n.initializer))
          literal(n.initializer, n.initializer.text, true);
        else if (ts.isJsxExpression(n.initializer) && n.initializer.expression)
          expression(n.initializer.expression);
      }
      if (
        n.initializer &&
        ts.isJsxExpression(n.initializer) &&
        n.initializer.expression
      )
        walk(n.initializer.expression);
      return;
    }
    if (
      ts.isJsxExpression(n) &&
      n.expression &&
      !ts.isJsxSpreadAttribute(n.parent)
    )
      expression(n.expression);
    ts.forEachChild(n, walk);
  }
  walk(root);
  if (!edits.length) return;
  const out = new MagicString(source);
  let cursor = 0;
  for (const e of edits.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (e.start < cursor) continue;
    out.overwrite(e.start, e.end, e.value);
    cursor = e.end;
  }
  out.append("\nimport { t as " + alias + ' } from "@elunir/autolingua";\n');
  return {
    code: out.toString(),
    map: out.generateMap({ hires: true, source: file, includeContent: true }),
  };
}

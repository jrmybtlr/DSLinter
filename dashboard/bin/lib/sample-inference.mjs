import ts from "typescript";

const MAX_ROWS = 12;

// Read syntax only. Never evaluate user expressions or copy arbitrary source strings.
export function inferSampleHints(declaration, template = "") {
  const hints = new Map();
  const parameter = declaration?.parameters?.[0]?.name;
  const aliases = new Map();
  if (parameter && ts.isObjectBindingPattern(parameter)) {
    for (const binding of parameter.elements) {
      if (ts.isIdentifier(binding.name))
        aliases.set(binding.name.text, binding.propertyName?.text ?? binding.name.text);
    }
  }
  function prop(node) {
    if (ts.isIdentifier(node)) return parameter ? aliases.get(node.text) : node.text;
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === (parameter?.text ?? "props")
    )
      return node.name.text;
  }
  function hint(node) {
    const key = prop(node);
    if (!key) return {};
    if (!hints.has(key)) hints.set(key, {});
    return hints.get(key);
  }
  function requireRows(node, count, exact = false) {
    if (!Number.isSafeInteger(count) || count < 1) return;
    const target = hint(node);
    target.minimum = Math.max(target.minimum ?? 0, count);
    if (exact) target.exact = count;
    target.rows = Math.min(MAX_ROWS, Math.max(target.minimum, target.exact ?? 3));
  }
  function visit(node) {
    if (ts.isElementAccessExpression(node) && ts.isNumericLiteral(node.argumentExpression))
      requireRows(node.expression, Number(node.argumentExpression.text) + 1);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression;
      if (method.name.text === "toFixed") hint(method.expression).decimal = true;
    }
    if (ts.isBinaryExpression(node)) {
      const { left, right, operatorToken } = node;
      const op = operatorToken.kind;
      const equal = op === ts.SyntaxKind.EqualsEqualsEqualsToken;
      if (
        ts.isPropertyAccessExpression(left) &&
        left.name.text === "length" &&
        ts.isNumericLiteral(right)
      ) {
        const count = Number(right.text);
        if (op === ts.SyntaxKind.GreaterThanToken) requireRows(left.expression, count + 1);
        if (op === ts.SyntaxKind.GreaterThanEqualsToken || equal)
          requireRows(left.expression, count, equal);
      }
      if (equal && ts.isStringLiteral(right) && /^[a-z][\w-]{0,31}$/i.test(right.text)) {
        const key = prop(left);
        if (
          /^(status|mode|state|variant|view)$/i.test(key ?? "") &&
          !/^(error|loading|empty|disabled|hidden|failed)$/i.test(right.text)
        )
          hint(left).choice ??= right.text;
      }
    }
    ts.forEachChild(node, visit);
  }
  if (declaration) visit(declaration.body ?? declaration);
  for (const match of template.matchAll(
    /(?:v-if|v-else-if|v-show)\s*=\s*(["'])(.*?)\1|{{([\s\S]*?)}}/g,
  )) {
    const expression = (match[2] ?? match[3]).replaceAll("&gt;", ">");
    visit(ts.createSourceFile("template.ts", `(${expression})`, ts.ScriptTarget.Latest));
  }
  const length = Math.max(hints.get("labels")?.rows ?? 0, hints.get("values")?.rows ?? 0);
  if (length)
    for (const key of ["labels", "values"]) hints.set(key, { ...hints.get(key), rows: length });
  return hints;
}

// Only change generated, unconstrained primitives. Never add absent optional fields.
export function relateSamples(samples, types, hints = new Map()) {
  const canSet = (key, kind) => types[key] === kind && typeof samples[key] === kind;
  for (const [key, hint] of hints) {
    if (hint.decimal && canSet(key, "number") && Number.isInteger(samples[key]))
      samples[key] += 0.25;
    if (hint.choice && canSet(key, "string")) samples[key] = hint.choice;
  }
  const { min, max, value, quantity, price, unitPrice, subtotal, tax } = samples;
  if (canSet("value", "number") && typeof min === "number" && typeof max === "number" && min <= max)
    samples.value = Math.min(max, Math.max(min, value));
  const unit = unitPrice ?? price;
  const round = (amount) => Math.round(amount * 100) / 100;
  const product =
    typeof quantity === "number" && typeof unit === "number" ? unit * quantity : undefined;
  if (Number.isFinite(product) && canSet("subtotal", "number")) samples.subtotal = round(product);
  if (canSet("total", "number")) {
    const base = typeof subtotal === "number" ? samples.subtotal : product;
    if (Number.isFinite(base) && (tax === undefined || typeof tax === "number"))
      samples.total = round(base + (tax ?? 0));
  }
  for (const [start, end] of [
    ["startDate", "endDate"],
    ["startsAt", "endsAt"],
    ["start", "end"],
  ]) {
    const from = samples[start];
    const to = samples[end];
    if (from?.$dslinter === "date" && to?.$dslinter === "date")
      to.value = new Date(Date.parse(from.value) + 3600000).toISOString();
    else if (
      canSet(end, "string") &&
      typeof from === "string" &&
      /^\d{4}-\d\d-\d\d(T.*)?$/.test(from)
    ) {
      const date = new Date(from.length === 10 ? from : from + "Z");
      if (Number.isFinite(date.getTime()))
        samples[end] = new Date(date.getTime() + (from.length === 10 ? 86400000 : 3600000))
          .toISOString()
          .slice(0, from.length);
    }
  }
  const lists = Object.values(samples).filter((list) => Array.isArray(list) && list[0]?.id != null);
  if (lists.length === 1) {
    const id = lists[0][0].id;
    if (["number", "string"].includes(typeof id) && canSet("selectedId", typeof id))
      samples.selectedId = id;
  }
  return samples;
}

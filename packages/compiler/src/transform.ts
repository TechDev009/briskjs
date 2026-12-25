import { parse } from "@babel/parser";
import { isInlineEventAttr, isStringBooleanAttr, normalizeHtmlAttrName } from "@briskjs/shared";

export interface CompileOptions {
  readonly filename: string;
  readonly dev: boolean;
  readonly optimizeNodeModules: boolean;
  /**
   * The caller guarantees that every `{expression}` child is text, that nothing inspects or
   * clones the lowered elements, and that the output never renders on a server. Without it
   * only JSX that is provably safe to lower is touched.
   */
  readonly trustPrimitiveSlots?: boolean;
}

export type CompiledSlotKind = "text" | "attr" | "event" | "spread" | "html";

export interface CompiledSlotMeta {
  readonly kind: CompiledSlotKind;
  readonly expression: string;
  readonly path: readonly number[];
  readonly attrName?: string;
  readonly eventName?: string;
}

export interface CompiledBlockDescriptor {
  readonly id: string;
  readonly staticHtmlTemplate: string;
  readonly dynamicSlotCount: number;
  readonly slots: readonly CompiledSlotMeta[];
  readonly isSvg?: boolean;
}

export interface CompileResult {
  readonly code: string;
  readonly blocks: readonly CompiledBlockDescriptor[];
  readonly fellBackToVdom: boolean;
}

/** The parts of a Babel AST node this transform reads. */
interface Node {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly [field: string]: unknown;
}

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const VOID_TAGS: ReadonlySet<string> = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);

/** Roots that `template.innerHTML` would create in the HTML namespace. */
const SVG_CHILD_TAGS: ReadonlySet<string> = new Set(
  "circle clipPath defs ellipse g line linearGradient mask path pattern polygon polyline radialGradient rect stop symbol text tspan use".split(
    " ",
  ),
);

/** Tags whose behaviour depends on props or placement that a cloned template cannot reproduce. */
const UNSUPPORTED_TAGS: ReadonlySet<string> = new Set(
  "image link meta noscript option rp rt script select style template textarea title".split(" "),
);

/** The only dynamic attributes lowered without `trustPrimitiveSlots`. */
const PLAIN_ATTRS: ReadonlySet<string> = new Set(
  "action alt className colSpan crossOrigin cx cy d decoding dir disabled draggable fill formAction height href htmlFor id lang loading max maxLength min minLength multiple name opacity pattern placeholder points r readOnly rel required role rowSpan rx ry scope sizes src srcSet step stroke strokeLinecap strokeLinejoin strokeWidth tabIndex target title transform type viewBox width wrap x x1 x2 xlinkHref y y1 y2".split(
    " ",
  ),
);

/** Start tags that implicitly close an open `<p>`. */
const CLOSES_P: ReadonlySet<string> = new Set(
  "address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p plaintext pre search section summary table ul xmp".split(
    " ",
  ),
);

const HEADING = /^h[1-6]$/;

/** The only parents the HTML parser leaves each table part under. */
const TABLE_PARENTS: ReadonlyMap<string, readonly string[]> = new Map([
  ["caption", ["table"]],
  ["colgroup", ["table"]],
  ["col", ["colgroup"]],
  ["thead", ["table"]],
  ["tbody", ["table"]],
  ["tfoot", ["table"]],
  ["tr", ["thead", "tbody", "tfoot"]],
  ["td", ["tr"]],
  ["th", ["tr"]],
]);

/** Elements whose stray text and unexpected children the parser moves elsewhere. */
const TABLE_CONTAINERS: ReadonlySet<string> = new Set(
  "table thead tbody tfoot tr colgroup".split(" "),
);

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && typeof (value as Node).type === "string";
}

function child(node: Node, field: string): Node | undefined {
  const value = node[field];
  return isNode(value) ? value : undefined;
}

function children(node: Node, field: string): Node[] {
  const value = node[field];
  return Array.isArray(value) ? value.filter(isNode) : [];
}

/** Depth-first walk; returning `false` from `visit` skips the node's subtree. */
function walk(
  node: Node,
  visit: (node: Node, ancestors: readonly Node[]) => boolean,
  ancestors: Node[] = [],
): void {
  if (!visit(node, ancestors)) return;
  ancestors.push(node);
  for (const key in node) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) walk(item, visit, ancestors);
    } else if (isNode(value)) {
      walk(value, visit, ancestors);
    }
  }
  ancestors.pop();
}

function parseModule(source: string): Node | null {
  try {
    const file = parse(source, { sourceType: "module", plugins: ["jsx", "typescript"] });
    const program: unknown = file.program;
    return isNode(program) ? program : null;
  } catch {
    // Not our error to report: the bundler's own parser will, with a better message.
    return null;
  }
}

function shouldBail(source: string, options: CompileOptions): boolean {
  if (!options.optimizeNodeModules && options.filename.includes("node_modules")) return true;
  return /\bcloneElement\b/.test(source);
}

function slice(source: string, node: Node): string {
  return source.slice(node.start, node.end);
}

function applyEdits(source: string, edits: readonly Edit[]): string {
  let out = "";
  let cursor = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    out += source.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  return out + source.slice(cursor);
}

/** JSX's whitespace rule: lines are trimmed and blank ones vanish. */
function cleanJsxText(value: string): string {
  const lines = value.split(/\r\n|\n|\r/);
  let lastNonBlank = 0;
  for (let i = 0; i < lines.length; i += 1) if (/[^ \t]/.test(lines[i] ?? "")) lastNonBlank = i;
  let out = "";
  for (let i = 0; i < lines.length; i += 1) {
    let line = (lines[i] ?? "").replace(/\t/g, " ");
    if (i !== 0) line = line.replace(/^ +/, "");
    if (i !== lines.length - 1) line = line.replace(/ +$/, "");
    if (line) out += i === lastNonBlank ? line : `${line} `;
  }
  return out;
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function containsJsx(node: Node): boolean {
  let found = false;
  walk(node, (current) => {
    if (current.type === "JSXElement" || current.type === "JSXFragment") found = true;
    return !found;
  });
  return found;
}

interface Lowering {
  readonly source: string;
  readonly trusted: boolean;
  readonly slots: CompiledSlotMeta[];
  /** Source spans the fallback render replaces with slot reads, or drops. */
  readonly holes: Edit[];
  keyExpression: string | undefined;
  isSvg: boolean;
}

function tagName(element: Node): string | null {
  const name = child(child(element, "openingElement") ?? element, "name");
  return name?.type === "JSXIdentifier" ? String(name["name"]) : null;
}

function addSlot(ctx: Lowering, expression: Node, slot: CompiledSlotMeta): void {
  ctx.holes.push({
    start: expression.start,
    end: expression.end,
    text: `__s[${ctx.slots.length}]`,
  });
  ctx.slots.push(slot);
}

/** Emits the attribute's static HTML or records a slot; `null` when it cannot be lowered. */
function lowerAttribute(attribute: Node, path: readonly number[], ctx: Lowering): string | null {
  if (attribute.type === "JSXSpreadAttribute") {
    const argument = child(attribute, "argument");
    if (!ctx.trusted || argument === undefined) return null;
    ctx.slots.push({ kind: "spread", expression: slice(ctx.source, argument), path });
    return "";
  }
  const nameNode = child(attribute, "name");
  if (nameNode?.type !== "JSXIdentifier") return null;
  const name = String(nameNode["name"]);
  let value = child(attribute, "value");
  if (value?.type === "JSXExpressionContainer") value = child(value, "expression");

  if (name === "key") {
    // Only the root's key matters: everything below it is one static tree.
    if (path.length === 0 && value !== undefined) ctx.keyExpression = slice(ctx.source, value);
    ctx.holes.push({ start: attribute.start, end: attribute.end, text: "" });
    return "";
  }
  // suppressHydrationWarning needs the VDOM: a block reports any server text difference.
  if (name === "ref" || name === "style" || name === "suppressHydrationWarning") return null;

  const attr = normalizeHtmlAttrName(name);
  if (value === undefined || value.type === "StringLiteral") {
    const text = value === undefined ? undefined : String(value["value"]);
    if (isInlineEventAttr(name)) return null;
    if (!ctx.trusted) {
      if (/^(value|checked|defaultValue|defaultChecked|muted|autoFocus)$/.test(name)) return null;
      // Templates bypass URL sanitization, so static URLs with a scheme go through an attr slot.
      if (/^(href|src|action|formaction|xlinkhref)$/i.test(name) && text?.includes(":")) {
        ctx.slots.push({ kind: "attr", attrName: name, expression: JSON.stringify(text), path });
        return "";
      }
    }
    const fallback = isStringBooleanAttr(attr) ? "true" : "";
    return ` ${attr}="${escapeAttr(text ?? fallback)}"`;
  }

  if (name === "dangerouslySetInnerHTML") {
    if (!ctx.trusted) return null;
    addSlot(ctx, value, { kind: "html", expression: slice(ctx.source, value), path });
    return "";
  }
  if (containsJsx(value)) return null;
  if (/^on[A-Z]/.test(name)) {
    if (name.endsWith("Capture")) return null;
    addSlot(ctx, value, {
      kind: "event",
      eventName: name.slice(2).toLowerCase(),
      expression: slice(ctx.source, value),
      path,
    });
    return "";
  }
  if (!ctx.trusted && !PLAIN_ATTRS.has(name) && !/^(data|aria)-/.test(name)) return null;
  addSlot(ctx, value, {
    kind: "attr",
    attrName: name,
    expression: slice(ctx.source, value),
    path,
  });
  return "";
}

/** Whether an open `tag` would be closed by another one before reaching its `scope`. */
function reopens(tags: readonly string[], scope: readonly string[], ancestors: readonly string[]) {
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const ancestor = ancestors[i] as string;
    if (tags.includes(ancestor)) return true;
    if (scope.includes(ancestor)) return false;
  }
  return false;
}

/** Markup the parser would restructure, which would break the recorded child paths. */
function isValidNesting(tag: string, ancestors: readonly string[]): boolean {
  if (tag === "html" || tag === "head" || tag === "body" || tag === "frameset") return false;
  // HTML elements break out of foreign content; SVG elements are unknown tags outside it.
  if (ancestors.includes("svg")) return SVG_CHILD_TAGS.has(tag) || tag === "svg";
  if (SVG_CHILD_TAGS.has(tag)) return false;
  const parent = ancestors[ancestors.length - 1];
  const tableParents = TABLE_PARENTS.get(tag);
  if (parent !== undefined) {
    if (tableParents !== undefined && !tableParents.includes(parent)) return false;
    if (tableParents === undefined && TABLE_CONTAINERS.has(parent)) return false;
    if (HEADING.test(tag) && HEADING.test(parent)) return false;
  }
  if (CLOSES_P.has(tag) && ancestors.includes("p")) return false;
  if (tag === "table" && ancestors.includes("caption")) return false;
  if (tag === "li" && reopens(["li"], ["ul", "ol", "menu"], ancestors)) return false;
  if ((tag === "dd" || tag === "dt") && reopens(["dd", "dt"], ["dl"], ancestors)) return false;
  if (/^(a|button|form|nobr)$/.test(tag) && ancestors.includes(tag)) return false;
  return true;
}

function lowerElement(
  element: Node,
  path: readonly number[],
  ancestors: readonly string[],
  ctx: Lowering,
): string | null {
  const tag = tagName(element);
  if (tag === null || !/^[a-z][a-zA-Z0-9]*$/.test(tag)) return null;
  if (!ctx.trusted && UNSUPPORTED_TAGS.has(tag)) return null;
  const inSvg = tag === "svg" || ancestors.includes("svg");
  if (ancestors.length === 0 && SVG_CHILD_TAGS.has(tag)) return null;
  if (ancestors.includes("foreignObject") || !isValidNesting(tag, ancestors)) return null;
  if (inSvg) ctx.isSvg = true;

  let attrs = "";
  const opening = child(element, "openingElement");
  for (const attribute of opening === undefined ? [] : children(opening, "attributes")) {
    const html = lowerAttribute(attribute, path, ctx);
    if (html === null) return null;
    attrs += html;
  }

  const nodes = children(element, "children");
  if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;

  let body = "";
  let index = 0;
  let previousWasText = false;
  const appendText = (text: string): number => {
    // The HTML parser merges adjacent text, so keep the nodes apart with a comment.
    if (previousWasText) {
      body += "<!---->";
      index += 1;
    }
    body += text;
    previousWasText = true;
    index += 1;
    return index - 1;
  };

  const below = [...ancestors, tag];
  for (const node of nodes) {
    if (node.type === "JSXText") {
      const text = cleanJsxText(String(node["value"]));
      if (text !== "" && TABLE_CONTAINERS.has(tag)) return null;
      if (text !== "") appendText(escapeText(text));
      continue;
    }
    if (node.type === "JSXExpressionContainer") {
      const expression = child(node, "expression");
      if (expression === undefined || expression.type === "JSXEmptyExpression") continue;
      if (expression.type === "StringLiteral" && expression["value"] !== "") {
        if (TABLE_CONTAINERS.has(tag)) return null;
        appendText(escapeText(String(expression["value"])));
        continue;
      }
      if (containsJsx(expression) || TABLE_CONTAINERS.has(tag)) return null;
      const at = appendText(" ");
      addSlot(ctx, expression, {
        kind: "text",
        expression: slice(ctx.source, expression),
        path: [...path, at],
      });
      continue;
    }
    if (node.type !== "JSXElement") return null;
    const html = lowerElement(node, [...path, index], below, ctx);
    if (html === null) return null;
    body += html;
    previousWasText = false;
    index += 1;
  }
  return `<${tag}${attrs}>${body}</${tag}>`;
}

function lower(
  element: Node,
  source: string,
  trusted: boolean,
): (Lowering & { readonly html: string }) | null {
  const ctx: Lowering = {
    source,
    trusted,
    slots: [],
    holes: [],
    keyExpression: undefined,
    isSvg: false,
  };
  const html = lowerElement(element, [], [], ctx);
  return html === null ? null : { ...ctx, html };
}

function isPascalCase(node: Node | undefined): boolean {
  return node?.type === "Identifier" && /^[A-Z]/.test(String(node["name"]));
}

/**
 * Whether this JSX is what a component renders. Elements used any other way may be passed to
 * another component that inspects or clones them, which a compiled block cannot survive.
 */
function isListCallback(ancestors: readonly Node[], fnIndex: number): boolean {
  const fn = ancestors[fnIndex] as Node;
  const call = ancestors[fnIndex - 1];
  if (call?.type !== "CallExpression" || children(call, "arguments")[0] !== fn) return false;
  const callee = child(call, "callee");
  if (callee?.type !== "MemberExpression") return false;
  const prop = child(callee, "property");
  return prop?.type === "Identifier" && (prop["name"] === "map" || prop["name"] === "flatMap");
}

function hasForeignAncestor(ancestors: readonly Node[]): boolean {
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const a = ancestors[i] as Node;
    if (a.type !== "JSXElement") continue;
    const name = tagName(a);
    if (name === "svg" || name === "math" || name === "foreignObject") return true;
  }
  return false;
}

function isRenderResult(ancestors: readonly Node[], node: Node): boolean {
  let current = node;
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const parent = ancestors[i] as Node;
    if (parent.type === "ReturnStatement") {
      let climbed = false;
      for (let j = i - 1; j >= 0; j -= 1) {
        const owner = ancestors[j] as Node;
        if (/Function/.test(owner.type)) {
          if (isComponent(ancestors, j)) return true;
          if (isListCallback(ancestors, j)) {
            current = ancestors[j - 1] as Node;
            i = j - 1;
            climbed = true;
            break;
          }
          return false;
        }
      }
      if (climbed) continue;
      return false;
    }
    if (parent.type === "ArrowFunctionExpression" && child(parent, "body") === current) {
      if (isComponent(ancestors, i)) return true;
      if (isListCallback(ancestors, i)) {
        current = ancestors[i - 1] as Node;
        i -= 1;
        continue;
      }
      return false;
    }
    const passesThrough =
      parent.type === "ParenthesizedExpression" ||
      parent.type === "JSXExpressionContainer" ||
      // A user component may inspect or clone its children, so only host elements qualify.
      (parent.type === "JSXElement" && /^[a-z]/.test(tagName(parent) ?? "")) ||
      parent.type === "JSXFragment" ||
      (parent.type === "ConditionalExpression" && child(parent, "test") !== current) ||
      (parent.type === "LogicalExpression" && child(parent, "right") === current);
    if (!passesThrough) return false;
    current = parent;
  }
  return false;
}

/** Whether `call` is `memo(fn)` or `forwardRef(fn)`, however it was imported. */
function wrapsComponent(call: Node, fn: Node): boolean {
  if (call.type !== "CallExpression" || children(call, "arguments")[0] !== fn) return false;
  const callee = child(call, "callee");
  const name = callee?.type === "MemberExpression" ? child(callee, "property") : callee;
  return name?.type === "Identifier" && /^(memo|forwardRef)$/.test(String(name["name"]));
}

function isComponent(ancestors: readonly Node[], index: number): boolean {
  let at = index;
  while (at > 0 && wrapsComponent(ancestors[at - 1] as Node, ancestors[at] as Node)) at -= 1;
  const fn = ancestors[index] as Node;
  if (isPascalCase(child(fn, "id"))) return true;
  const parent = ancestors[at - 1];
  return parent?.type === "VariableDeclarator" && isPascalCase(child(parent, "id"));
}

function needsBraces(parent: Node | undefined): boolean {
  return (
    parent?.type === "JSXElement" ||
    parent?.type === "JSXFragment" ||
    parent?.type === "JSXAttribute"
  );
}

function bindingLiteral(slot: CompiledSlotMeta): string {
  const extra =
    slot.kind === "event"
      ? `, eventName: ${JSON.stringify(slot.eventName)}`
      : slot.kind === "attr"
        ? `, attrName: ${JSON.stringify(slot.attrName)}`
        : "";
  return `{ kind: "${slot.kind}", path: [${slot.path.join(", ")}]${extra} }`;
}

/** Collects module-level bound names so added imports never shadow or collide with existing ones. */
function collectModuleBindings(program: Node): {
  readonly byImport: Map<string, string>;
  readonly bound: Set<string>;
} {
  const byImport = new Map<string, string>();
  const bound = new Set<string>();
  const recordPattern = (pat: Node | undefined): void => {
    if (pat === undefined) return;
    if (pat.type === "Identifier") {
      bound.add(String(pat["name"]));
    } else if (pat.type === "ObjectPattern") {
      for (const prop of children(pat, "properties")) {
        recordPattern(child(prop, prop.type === "RestElement" ? "argument" : "value"));
      }
    } else if (pat.type === "ArrayPattern") {
      for (const el of children(pat, "elements")) {
        recordPattern(el.type === "RestElement" ? child(el, "argument") : el);
      }
    } else if (pat.type === "AssignmentPattern") {
      recordPattern(child(pat, "left"));
    }
  };
  for (const raw of children(program, "body")) {
    const stmt =
      raw.type === "ExportNamedDeclaration" || raw.type === "ExportDefaultDeclaration"
        ? child(raw, "declaration")
        : raw;
    if (raw.type === "ImportDeclaration") {
      const from = String(child(raw, "source")?.["value"] ?? "");
      for (const spec of children(raw, "specifiers")) {
        const local = String(child(spec, "local")?.["name"] ?? "");
        if (local !== "") bound.add(local);
        if (spec.type === "ImportSpecifier") {
          const importedNode = child(spec, "imported");
          const imported = String(importedNode?.["name"] ?? importedNode?.["value"] ?? "");
          if (from !== "" && imported !== "") byImport.set(`${from}\0${imported}`, local);
        }
      }
      continue;
    }
    if (stmt === undefined) continue;
    if (stmt.type === "VariableDeclaration") {
      for (const decl of children(stmt, "declarations")) recordPattern(child(decl, "id"));
    } else if (stmt.type === "FunctionDeclaration" || stmt.type === "ClassDeclaration") {
      const id = child(stmt, "id");
      if (id?.type === "Identifier") bound.add(String(id["name"]));
    }
  }
  return { byImport, bound };
}

function resolveImports(
  program: Node,
  imports: ReadonlyArray<readonly [name: string, from: string]>,
): { readonly names: Map<string, string>; readonly lines: string[] } {
  const { byImport, bound } = collectModuleBindings(program);
  const names = new Map<string, string>();
  const lines: string[] = [];
  for (const [name, from] of imports) {
    const existing = byImport.get(`${from}\0${name}`);
    if (existing !== undefined) {
      names.set(name, existing);
      continue;
    }
    let local = name;
    if (bound.has(local)) {
      local = `__gd_${name}`;
      let n = 1;
      while (bound.has(local)) {
        local = `__gd_${name}_${n}`;
        n += 1;
      }
    }
    bound.add(local);
    names.set(name, local);
    lines.push(
      local === name
        ? `import { ${name} } from "${from}";`
        : `import { ${name} as ${local} } from "${from}";`,
    );
  }
  return { names, lines };
}

/** Adds the imports and module-level factories the lowered calls refer to. */
function withPrelude(
  code: string,
  program: Node,
  importLines: readonly string[],
  declarations: readonly string[],
): string {
  // Directives such as "use client" only count when they stay first.
  const at = children(program, "directives").at(-1)?.end ?? 0;
  const prelude = [...importLines, ...declarations].join("\n");
  if (prelude === "") return code;
  return `${code.slice(0, at)}${at === 0 ? "" : "\n"}${prelude}\n${code.slice(at)}`;
}

function compileBlocks(
  source: string,
  options: CompileOptions,
  prefix: "__block" | "__cond",
): CompileResult {
  const unchanged: CompileResult = { code: source, blocks: [], fellBackToVdom: true };
  if (shouldBail(source, options)) return unchanged;
  const program = parseModule(source);
  if (program === null) return unchanged;

  const trusted = options.trustPrimitiveSlots === true;
  const blocks: CompiledBlockDescriptor[] = [];
  const edits: Edit[] = [];
  const declarations: string[] = [];
  const resolved = resolveImports(program, [
    ["createCompiledBlockVNode", "@briskjs/core"],
    ["createDomCompiledBlockFactory", "@briskjs/dom"],
  ]);
  const vnodeFn = resolved.names.get("createCompiledBlockVNode") ?? "createCompiledBlockVNode";
  const factoryFn =
    resolved.names.get("createDomCompiledBlockFactory") ?? "createDomCompiledBlockFactory";

  const emit = (element: Node, lowered: NonNullable<ReturnType<typeof lower>>): string => {
    const id = `${prefix}_${blocks.length}`;
    blocks.push({
      id,
      staticHtmlTemplate: lowered.html,
      dynamicSlotCount: lowered.slots.length,
      slots: lowered.slots,
      ...(lowered.isSvg ? { isSvg: true } : {}),
    });
    // Default mode cannot know a slot holds text, so the block carries the element it stands for.
    const holes = lowered.holes.map((hole) => ({
      start: hole.start - element.start,
      end: hole.end - element.start,
      text: hole.text,
    }));
    const render = trusted ? "" : `, void 0, (__s) => ${applyEdits(slice(source, element), holes)}`;
    declarations.push(
      `const ${id} = ${factoryFn}(${JSON.stringify(lowered.html)}, [${lowered.slots.map(bindingLiteral).join(", ")}]${render});`,
    );
    const args = lowered.slots.map((slot) => slot.expression).join(", ");
    const key = lowered.keyExpression === undefined ? "" : `, ${lowered.keyExpression}`;
    const call = `${vnodeFn}(${id}, [${args}]${key})`;
    edits.push({ start: element.start, end: element.end, text: call });
    return call;
  };

  walk(program, (node, ancestors) => {
    if (prefix === "__cond") {
      if (node.type !== "ConditionalExpression") return true;
      const consequent = child(node, "consequent");
      const alternate = child(node, "alternate");
      if (consequent?.type !== "JSXElement" || alternate?.type !== "JSXElement") return true;
      if (!trusted && !isRenderResult(ancestors, node)) return true;
      const a = lower(consequent, source, trusted);
      const b = lower(alternate, source, trusted);
      if (a === null || b === null) return true;
      emit(consequent, a);
      emit(alternate, b);
      return false;
    }
    if (node.type !== "JSXElement") return true;
    if (hasForeignAncestor(ancestors)) return false;
    if (!trusted && !isRenderResult(ancestors, node)) return true;
    const lowered = lower(node, source, trusted);
    if (lowered === null) return true;
    const call = emit(node, lowered);
    if (needsBraces(ancestors.at(-1))) {
      edits[edits.length - 1] = { start: node.start, end: node.end, text: `{${call}}` };
    }
    return false;
  });

  if (blocks.length === 0) return unchanged;
  const code = withPrelude(applyEdits(source, edits), program, resolved.lines, declarations);
  return { code, blocks, fellBackToVdom: false };
}

/**
 * Lowers static lowercase element trees into hoisted `<template>` blocks with exact DOM
 * `childNodes` slot paths, and leaves everything it cannot prove safe to the VDOM.
 */
export function compileJsxFastPath(source: string, options: CompileOptions): CompileResult {
  return compileBlocks(source, options, "__block");
}

/** Lowers `cond ? <a /> : <b />` when both branches can be compiled. */
export function compileConditionalFastPath(source: string, options: CompileOptions): CompileResult {
  return compileBlocks(source, options, "__cond");
}

function componentName(element: Node): string | null {
  let name = child(child(element, "openingElement") ?? element, "name");
  const parts: string[] = [];
  while (name?.type === "JSXMemberExpression") {
    parts.unshift(String(child(name, "property")?.["name"]));
    name = child(name, "object");
  }
  if (name?.type !== "JSXIdentifier") return null;
  const head = String(name["name"]);
  return /^[A-Z]/.test(head) || parts.length > 0 ? [head, ...parts].join(".") : null;
}

/** The `createElement(...)` call for a component element, or `null` to leave it as JSX. */
function lowerComponent(element: Node, source: string, count: { value: number }): string | null {
  const tag = componentName(element);
  if (tag === null) return null;
  const props: string[] = [];
  const opening = child(element, "openingElement");
  for (const attribute of opening === undefined ? [] : children(opening, "attributes")) {
    if (attribute.type === "JSXSpreadAttribute") {
      const argument = child(attribute, "argument");
      if (argument === undefined) return null;
      props.push(`...${slice(source, argument)}`);
      continue;
    }
    const nameNode = child(attribute, "name");
    if (nameNode?.type !== "JSXIdentifier") return null;
    const name = String(nameNode["name"]);
    const key = /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
    let value = child(attribute, "value");
    if (value?.type === "JSXExpressionContainer") value = child(value, "expression");
    const literal =
      value === undefined
        ? "true"
        : value.type === "StringLiteral"
          ? JSON.stringify(value["value"])
          : slice(source, value);
    props.push(`${key}: ${literal}`);
  }

  const args: string[] = [];
  for (const node of children(element, "children")) {
    if (node.type === "JSXText") {
      const text = cleanJsxText(String(node["value"]));
      if (text !== "") args.push(JSON.stringify(text));
    } else if (node.type === "JSXExpressionContainer") {
      const expression = child(node, "expression");
      if (expression !== undefined && expression.type !== "JSXEmptyExpression") {
        args.push(slice(source, expression));
      }
    } else if (node.type === "JSXSpreadChild") {
      return null;
    } else {
      args.push(lowerComponent(node, source, count) ?? slice(source, node));
    }
  }

  count.value += 1;
  const rest = args.length > 0 ? `, ${args.join(", ")}` : "";
  const propsLiteral = props.length > 0 ? `{ ${props.join(", ")} }` : "null";
  return `createElement(${tag}, ${propsLiteral}${rest})`;
}

/** Lowers component JSX into direct `createElement(Component, props, ...children)` calls. */
export function compileComponentFastPath(
  source: string,
  options: CompileOptions,
): { readonly code: string; readonly count: number; readonly fellBackToVdom: boolean } {
  const unchanged = { code: source, count: 0, fellBackToVdom: true };
  if (shouldBail(source, options)) return unchanged;
  const program = parseModule(source);
  if (program === null) return unchanged;

  const count = { value: 0 };
  const edits: Edit[] = [];
  walk(program, (node, ancestors) => {
    if (node.type !== "JSXElement") return true;
    const call = lowerComponent(node, source, count);
    if (call === null) return true;
    const text = needsBraces(ancestors.at(-1)) ? `{${call}}` : call;
    edits.push({ start: node.start, end: node.end, text });
    return false;
  });

  if (count.value === 0) return unchanged;
  return { code: applyEdits(source, edits), count: count.value, fellBackToVdom: false };
}

export interface CompiledPipelineResult {
  readonly code: string;
  readonly blocks: readonly CompiledBlockDescriptor[];
  readonly componentCount: number;
  readonly fellBackToVdom: boolean;
}

/**
 * Unified compiler fast-path pipeline composing conditional ternary branches, static
 * HTML/SVG/spread/html blocks, and PascalCase components.
 */
export function compileAllFastPaths(
  source: string,
  options: CompileOptions,
): CompiledPipelineResult {
  const condRes = compileConditionalFastPath(source, options);
  const jsxRes = compileJsxFastPath(condRes.code, options);
  const compRes = compileComponentFastPath(jsxRes.code, options);
  const program = compRes.count > 0 ? parseModule(compRes.code) : null;
  const compImport =
    program === null ? null : resolveImports(program, [["createElement", "@briskjs/core"]]);
  const code =
    program === null || compImport === null
      ? compRes.code
      : withPrelude(compRes.code, program, compImport.lines, []);

  const blocks = [...condRes.blocks, ...jsxRes.blocks];
  const fellBackToVdom = blocks.length === 0 && compRes.count === 0;

  return {
    code,
    blocks,
    componentCount: compRes.count,
    fellBackToVdom,
  };
}

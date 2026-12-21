import { normalizeHtmlAttrName } from "@reactant/shared";

export interface CompileOptions {
  readonly filename: string;
  readonly dev: boolean;
  readonly optimizeNodeModules: boolean;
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

export interface CompiledListBlockDescriptor {
  readonly id: string;
  readonly listExpr: string;
  readonly itemParam: string;
  readonly keyExpression: string;
  readonly staticHtmlTemplate: string;
  readonly slots: readonly CompiledSlotMeta[];
  readonly isSvg?: boolean;
}

export interface CompileListResult {
  readonly code: string;
  readonly lists: readonly CompiledListBlockDescriptor[];
  readonly fellBackToVdom: boolean;
}

const UNSAFE_DYNAMIC_PATTERNS: readonly RegExp[] = [/\bcloneElement\b/];

const VOID_TAGS: ReadonlySet<string> = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

interface ParsedJsx {
  readonly html: string;
  readonly slots: CompiledSlotMeta[];
  readonly keyExpression: string | undefined;
  readonly isSvg: boolean;
  readonly end: number;
}

function isIdentStart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || ch === "_" || ch === "$";
}

function isTagChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || ch === "-";
}

function isAttrNameChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 97 && c <= 122) ||
    (c >= 65 && c <= 90) ||
    (c >= 48 && c <= 57) ||
    ch === "-" ||
    ch === "_" ||
    ch === ":" ||
    ch === "."
  );
}

function skipWhitespace(src: string, idx: number): number {
  let i = idx;
  while (i < src.length) {
    const ch = src.charCodeAt(i);
    if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13) break;
    i += 1;
  }
  return i;
}

/**
 * Scans a balanced `{ ... }` JSX expression starting at the opening `{`.
 * Correctly handles nested braces and single/double/template quoted strings.
 */
function readBracedExpr(
  src: string,
  start: number,
): { readonly expr: string; readonly end: number } | null {
  if (src[start] !== "{") return null;
  let depth = 0;
  let i = start;
  let quote: string | null = null;
  while (i < src.length) {
    const ch = src[i] ?? "";
    if (quote !== null) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return { expr: src.slice(start + 1, i).trim(), end: i + 1 };
      }
    }
    i += 1;
  }
  return null;
}

/**
 * Recursive-descent parser for pure static lowercase HTML JSX trees (supporting
 * arbitrary nesting, self-closing tags, static attrs, dynamic attrs, events, and text slots).
 * Computes exact DOM `childNodes` path arrays matching `BlockSlotTarget` in `@reactant/dom`.
 */
function parseElement(
  src: string,
  start: number,
  path: readonly number[],
  slots: CompiledSlotMeta[],
  extractKey: boolean,
  allowEvents: boolean,
  inSvg = false,
): ParsedJsx | null {
  if (src[start] !== "<") return null;
  let i = start + 1;
  const tagStart = i;
  const first = src[i];
  if (first === undefined || first < "a" || first > "z") return null;
  while (i < src.length && isTagChar(src[i] ?? "")) i += 1;
  const tag = src.slice(tagStart, i);
  if (tag.length === 0) return null;

  const isSvg = tag === "svg" ? true : inSvg;
  const childInSvg = isSvg && tag !== "foreignObject";
  const formatAttr = (name: string): string =>
    isSvg && name !== "className" ? name : normalizeHtmlAttrName(name);

  let staticAttrs = "";
  let keyExpression: string | undefined;

  while (i < src.length) {
    i = skipWhitespace(src, i);
    const ch = src[i];
    if (ch === undefined) return null;
    if (ch === ">") {
      i += 1;
      break;
    }
    if (ch === "/" && src[i + 1] === ">") {
      const html = `<${tag}${staticAttrs}></${tag}>`;
      return { html, slots, keyExpression, isSvg, end: i + 2 };
    }

    if (ch === "{") {
      const braced = readBracedExpr(src, i);
      if (braced === null || !braced.expr.startsWith("...")) return null;
      slots.push({
        kind: "spread",
        expression: braced.expr.slice(3).trim(),
        path,
      });
      i = braced.end;
      continue;
    }

    const nameStart = i;
    if (!isIdentStart(ch)) return null;
    while (i < src.length && isAttrNameChar(src[i] ?? "")) i += 1;
    const rawName = src.slice(nameStart, i);
    if (rawName.length === 0) return null;

    i = skipWhitespace(src, i);
    if (src[i] !== "=") {
      staticAttrs += ` ${formatAttr(rawName)}=""`;
      continue;
    }
    i = skipWhitespace(src, i + 1);
    const valStart = src[i];
    if (valStart === '"' || valStart === "'") {
      const closeIdx = src.indexOf(valStart, i + 1);
      if (closeIdx === -1) return null;
      const staticVal = src.slice(i + 1, closeIdx);
      staticAttrs += ` ${formatAttr(rawName)}="${staticVal}"`;
      i = closeIdx + 1;
      continue;
    }
    if (valStart === "{") {
      const braced = readBracedExpr(src, i);
      if (braced === null) return null;
      i = braced.end;
      if (extractKey && rawName === "key") {
        keyExpression = braced.expr;
      } else if (rawName === "dangerouslySetInnerHTML") {
        slots.push({
          kind: "html",
          expression: braced.expr,
          path,
        });
      } else if (allowEvents && /^on[A-Z]/.test(rawName)) {
        slots.push({
          kind: "event",
          eventName: rawName.slice(2).toLowerCase(),
          expression: braced.expr,
          path,
        });
      } else {
        slots.push({
          kind: "attr",
          attrName: rawName,
          expression: braced.expr,
          path,
        });
      }
      continue;
    }
    return null;
  }

  if (VOID_TAGS.has(tag)) {
    return { html: `<${tag}${staticAttrs}>`, slots, keyExpression, isSvg, end: i };
  }

  let bodyHtml = "";
  let childIndex = 0;

  while (i < src.length) {
    if (src[i] === "<" && src[i + 1] === "/") {
      const closeStart = i + 2;
      let closeEnd = closeStart;
      while (closeEnd < src.length && isTagChar(src[closeEnd] ?? "")) closeEnd += 1;
      const closeTag = src.slice(closeStart, closeEnd);
      const afterClose = skipWhitespace(src, closeEnd);
      if (closeTag !== tag || src[afterClose] !== ">") return null;
      return {
        html: `<${tag}${staticAttrs}>${bodyHtml}</${tag}>`,
        slots,
        keyExpression,
        isSvg,
        end: afterClose + 1,
      };
    }

    if (src[i] === "<") {
      const childParsed = parseElement(
        src,
        i,
        [...path, childIndex],
        slots,
        false,
        allowEvents,
        childInSvg,
      );
      if (childParsed === null) return null;
      bodyHtml += childParsed.html;
      childIndex += 1;
      i = childParsed.end;
      continue;
    }

    if (src[i] === "{") {
      const braced = readBracedExpr(src, i);
      if (braced === null) return null;
      slots.push({ kind: "text", expression: braced.expr, path: [...path, childIndex] });
      bodyHtml += " ";
      childIndex += 1;
      i = braced.end;
      continue;
    }

    const nextSpecial = findNextSpecial(src, i);
    const textChunk = src.slice(i, nextSpecial);
    if (textChunk.length > 0) {
      bodyHtml += textChunk;
      childIndex += 1;
      i = nextSpecial;
    }
  }

  return null;
}

function findNextSpecial(src: string, start: number): number {
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "<" || ch === "{") return i;
    i += 1;
  }
  return i;
}

function shouldBail(source: string, options: CompileOptions): boolean {
  if (!options.optimizeNodeModules && options.filename.includes("node_modules")) {
    return true;
  }
  for (const pattern of UNSAFE_DYNAMIC_PATTERNS) {
    if (pattern.test(source)) return true;
  }
  return false;
}

function formatSlotBindingLiteral(slot: CompiledSlotMeta): string {
  const pathLit = `[${slot.path.join(", ")}]`;
  if (slot.kind === "text") {
    return `{ kind: "text", path: ${pathLit} }`;
  }
  if (slot.kind === "event") {
    return `{ kind: "event", path: ${pathLit}, eventName: "${slot.eventName ?? ""}" }`;
  }
  if (slot.kind === "spread") {
    return `{ kind: "spread", path: ${pathLit} }`;
  }
  if (slot.kind === "html") {
    return `{ kind: "html", path: ${pathLit} }`;
  }
  return `{ kind: "attr", path: ${pathLit}, attrName: "${slot.attrName ?? ""}" }`;
}

/**
 * Analyzes JSX source and lowers pure static lowercase HTML element trees
 * (including arbitrarily nested elements and self-closing tags) into hoisted
 * `<template>` descriptors with exact DOM `childNodes` slot path metadata.
 * Falls back cleanly to VDOM whenever spreads, custom components, or dynamic constructs appear.
 */
export function compileJsxFastPath(source: string, options: CompileOptions): CompileResult {
  if (shouldBail(source, options)) {
    return { code: source, blocks: [], fellBackToVdom: true };
  }

  const blocks: CompiledBlockDescriptor[] = [];
  let blockIndex = 0;
  let out = "";
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const startQ = i;
      i += 1;
      while (i < source.length) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === ch) {
          i += 1;
          break;
        }
        i += 1;
      }
      out += source.slice(startQ, i);
      continue;
    }
    const nextCh = source[i + 1];
    if (ch === "<" && nextCh !== undefined && nextCh >= "a" && nextCh <= "z") {
      const parsed = parseElement(source, i, [], [], false, false);
      if (parsed !== null) {
        const id = `__block_${blockIndex++}`;
        blocks.push({
          id,
          staticHtmlTemplate: parsed.html,
          dynamicSlotCount: parsed.slots.length,
          slots: parsed.slots,
          ...(parsed.isSvg ? { isSvg: true } : {}),
        });
        const exprArgs = parsed.slots.map((s) => s.expression).join(", ");
        out += `createCompiledBlockVNode(${id}, [${exprArgs}])`;
        i = parsed.end;
        continue;
      }
    }
    out += source[i] ?? "";
    i += 1;
  }

  return {
    code: out,
    blocks,
    fellBackToVdom: blocks.length === 0,
  };
}

const MAP_HEADER_RE =
  /([A-Za-z_$][A-Za-z0-9_$.]*)\.map\(\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)\s*=>\s*(\(\s*)?/g;

/**
 * Lowers pure keyed `.map((item) => <tag key={...}>...</tag>)` lists (including
 * nested HTML row templates like `<tr><td>{id}</td><td><a onClick={...}>{label}</a></td></tr>`)
 * into `createDomCompiledBlockListFactory(...)` calls with exact DOM slot paths and delegated events.
 * Falls back cleanly to VDOM on spreads, custom components, or `dangerouslySetInnerHTML`.
 */
export function compileListMapFastPath(source: string, options: CompileOptions): CompileListResult {
  if (shouldBail(source, options)) {
    return { code: source, lists: [], fellBackToVdom: true };
  }

  const lists: CompiledListBlockDescriptor[] = [];
  let listIdx = 0;
  let out = "";
  let cursor = 0;

  MAP_HEADER_RE.lastIndex = 0;
  let match: RegExpExecArray | null = MAP_HEADER_RE.exec(source);
  while (match !== null) {
    const matchStart = match.index;
    const afterHeader = matchStart + match[0].length;
    const hasParen = match[3] !== undefined;
    const listExpr = match[1] ?? "";
    const itemParam = match[2] ?? "";

    const parsed = parseElement(source, afterHeader, [], [], true, true);
    if (parsed !== null && parsed.keyExpression !== undefined) {
      let endIdx = skipWhitespace(source, parsed.end);
      if (hasParen) {
        if (source[endIdx] !== ")") {
          match = MAP_HEADER_RE.exec(source);
          continue;
        }
        endIdx = skipWhitespace(source, endIdx + 1);
      }
      if (source[endIdx] === ")") {
        endIdx += 1;
        const id = `__list_${listIdx++}`;
        lists.push({
          id,
          listExpr,
          itemParam,
          keyExpression: parsed.keyExpression,
          staticHtmlTemplate: parsed.html,
          slots: parsed.slots,
          ...(parsed.isSvg ? { isSvg: true } : {}),
        });
        const bindingsLiteral = parsed.slots.map(formatSlotBindingLiteral).join(", ");
        const slotExprs = parsed.slots.map((s) => s.expression).join(", ");
        out += source.slice(cursor, matchStart);
        out += `createDomCompiledBlockListFactory(${JSON.stringify(parsed.html)}, [${bindingsLiteral}], (${itemParam}) => ${parsed.keyExpression}, (${itemParam}) => [${slotExprs}])`;
        cursor = endIdx;
        MAP_HEADER_RE.lastIndex = endIdx;
        match = MAP_HEADER_RE.exec(source);
        continue;
      }
    }

    match = MAP_HEADER_RE.exec(source);
  }

  out += source.slice(cursor);

  return {
    code: out,
    lists,
    fellBackToVdom: lists.length === 0,
  };
}

const TERNARY_COND_RE = /([A-Za-z_$][A-Za-z0-9_$.]*)\s*\?\s*(?=<[a-z])/g;

/**
 * Lowers pure conditional ternary JSX (`cond ? <a ...>...</a> : <b ...>...</b>`)
 * where both branches are valid static HTML/SVG trees into compiled blocks.
 * Falls back cleanly to VDOM on spreads, PascalCase components, or `dangerouslySetInnerHTML`.
 */
export function compileConditionalFastPath(source: string, options: CompileOptions): CompileResult {
  if (shouldBail(source, options)) {
    return { code: source, blocks: [], fellBackToVdom: true };
  }

  const blocks: CompiledBlockDescriptor[] = [];
  let blockIndex = 0;
  let out = "";
  let cursor = 0;

  TERNARY_COND_RE.lastIndex = 0;
  let match: RegExpExecArray | null = TERNARY_COND_RE.exec(source);
  while (match !== null) {
    const matchStart = match.index;
    const condExpr = match[1] ?? "";
    const consequentStart = matchStart + match[0].length;
    const consequent = parseElement(source, consequentStart, [], [], false, false);
    if (consequent !== null) {
      const colonIdx = skipWhitespace(source, consequent.end);
      if (source[colonIdx] === ":") {
        const alternateStart = skipWhitespace(source, colonIdx + 1);
        const alternate = parseElement(source, alternateStart, [], [], false, false);
        if (alternate !== null) {
          const idA = `__cond_${blockIndex++}`;
          const idB = `__cond_${blockIndex++}`;
          blocks.push(
            {
              id: idA,
              staticHtmlTemplate: consequent.html,
              dynamicSlotCount: consequent.slots.length,
              slots: consequent.slots,
              ...(consequent.isSvg ? { isSvg: true } : {}),
            },
            {
              id: idB,
              staticHtmlTemplate: alternate.html,
              dynamicSlotCount: alternate.slots.length,
              slots: alternate.slots,
              ...(alternate.isSvg ? { isSvg: true } : {}),
            },
          );
          const argsA = consequent.slots.map((s) => s.expression).join(", ");
          const argsB = alternate.slots.map((s) => s.expression).join(", ");
          out += source.slice(cursor, matchStart);
          out += `${condExpr} ? createCompiledBlockVNode(${idA}, [${argsA}]) : createCompiledBlockVNode(${idB}, [${argsB}])`;
          cursor = alternate.end;
          TERNARY_COND_RE.lastIndex = alternate.end;
          match = TERNARY_COND_RE.exec(source);
          continue;
        }
      }
    }
    match = TERNARY_COND_RE.exec(source);
  }

  out += source.slice(cursor);
  return {
    code: out,
    blocks,
    fellBackToVdom: blocks.length === 0,
  };
}

function isComponentTagChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    (c >= 48 && c <= 57) ||
    ch === "_" ||
    ch === "$" ||
    ch === "."
  );
}

/**
 * Lowers PascalCase JSX component invocations (`<Button a={1} {...rest}>hi</Button>`,
 * `<Card.Header title="Hi" />`) into direct `createElement(Component, props, ...children)`
 * calls without intermediate JSX runtime overhead.
 */
export function compileComponentFastPath(
  source: string,
  options: CompileOptions,
): { readonly code: string; readonly count: number; readonly fellBackToVdom: boolean } {
  if (shouldBail(source, options)) {
    return { code: source, count: 0, fellBackToVdom: true };
  }

  let count = 0;
  let out = "";
  let i = 0;

  while (i < source.length) {
    const nextCh = source[i + 1];
    if (source[i] === "<" && nextCh !== undefined && nextCh >= "A" && nextCh <= "Z") {
      let pos = i + 1;
      const tagStart = pos;
      while (pos < source.length && isComponentTagChar(source[pos] ?? "")) pos += 1;
      const tag = source.slice(tagStart, pos);

      const propEntries: string[] = [];
      let selfClosing = false;
      let valid = tag.length > 0;

      while (valid && pos < source.length) {
        pos = skipWhitespace(source, pos);
        const ch = source[pos];
        if (ch === undefined) {
          valid = false;
          break;
        }
        if (ch === ">") {
          pos += 1;
          break;
        }
        if (ch === "/" && source[pos + 1] === ">") {
          selfClosing = true;
          pos += 2;
          break;
        }
        if (ch === "{") {
          const braced = readBracedExpr(source, pos);
          if (braced === null || !braced.expr.startsWith("...")) {
            valid = false;
            break;
          }
          propEntries.push(`...${braced.expr.slice(3).trim()}`);
          pos = braced.end;
          continue;
        }
        const nameStart = pos;
        if (!isIdentStart(ch)) {
          valid = false;
          break;
        }
        while (pos < source.length && isAttrNameChar(source[pos] ?? "")) pos += 1;
        const propName = source.slice(nameStart, pos);
        pos = skipWhitespace(source, pos);
        if (source[pos] !== "=") {
          propEntries.push(`${propName}: true`);
          continue;
        }
        pos = skipWhitespace(source, pos + 1);
        const valStart = source[pos];
        if (valStart === '"' || valStart === "'") {
          const closeIdx = source.indexOf(valStart, pos + 1);
          if (closeIdx === -1) {
            valid = false;
            break;
          }
          propEntries.push(`${propName}: ${JSON.stringify(source.slice(pos + 1, closeIdx))}`);
          pos = closeIdx + 1;
          continue;
        }
        if (valStart === "{") {
          const braced = readBracedExpr(source, pos);
          if (braced === null) {
            valid = false;
            break;
          }
          propEntries.push(`${propName}: ${braced.expr}`);
          pos = braced.end;
          continue;
        }
        valid = false;
      }

      if (valid) {
        const childArgs: string[] = [];
        if (!selfClosing) {
          let closed = false;
          while (pos < source.length) {
            if (source[pos] === "<" && source[pos + 1] === "/") {
              const closeStart = pos + 2;
              let closeEnd = closeStart;
              while (closeEnd < source.length && isComponentTagChar(source[closeEnd] ?? "")) {
                closeEnd += 1;
              }
              const closeTag = source.slice(closeStart, closeEnd);
              const afterClose = skipWhitespace(source, closeEnd);
              if (closeTag === tag && source[afterClose] === ">") {
                pos = afterClose + 1;
                closed = true;
                break;
              }
              valid = false;
              break;
            }
            if (source[pos] === "{") {
              const braced = readBracedExpr(source, pos);
              if (braced === null) {
                valid = false;
                break;
              }
              childArgs.push(braced.expr);
              pos = braced.end;
              continue;
            }
            if (source[pos] === "<") {
              valid = false;
              break;
            }
            const nextSpecial = findNextSpecial(source, pos);
            const rawText = source.slice(pos, nextSpecial).trim();
            if (rawText.length > 0) childArgs.push(JSON.stringify(rawText));
            pos = nextSpecial;
          }
          if (!closed) valid = false;
        }

        if (valid) {
          const propsLit = propEntries.length > 0 ? `{ ${propEntries.join(", ")} }` : "null";
          const argsLit = childArgs.length > 0 ? `, ${childArgs.join(", ")}` : "";
          out += `createElement(${tag}, ${propsLit}${argsLit})`;
          count += 1;
          i = pos;
          continue;
        }
      }
    }
    out += source[i] ?? "";
    i += 1;
  }

  return { code: out, count, fellBackToVdom: count === 0 };
}

export interface CompiledPipelineResult {
  readonly code: string;
  readonly blocks: readonly CompiledBlockDescriptor[];
  readonly lists: readonly CompiledListBlockDescriptor[];
  readonly componentCount: number;
  readonly fellBackToVdom: boolean;
}

/**
 * Unified compiler fast-path pipeline composing keyed `.map()` lists, conditional
 * ternary branches, static HTML/SVG/spread/html blocks, and PascalCase components.
 */
export function compileAllFastPaths(
  source: string,
  options: CompileOptions,
): CompiledPipelineResult {
  if (shouldBail(source, options)) {
    return { code: source, blocks: [], lists: [], componentCount: 0, fellBackToVdom: true };
  }

  const listRes = compileListMapFastPath(source, options);
  const condRes = compileConditionalFastPath(listRes.code, options);
  const jsxRes = compileJsxFastPath(condRes.code, options);
  const compRes = compileComponentFastPath(jsxRes.code, options);

  const blocks = [...condRes.blocks, ...jsxRes.blocks];
  const fellBackToVdom = listRes.lists.length === 0 && blocks.length === 0 && compRes.count === 0;

  return {
    code: compRes.code,
    blocks,
    lists: listRes.lists,
    componentCount: compRes.count,
    fellBackToVdom,
  };
}

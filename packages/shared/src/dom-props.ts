/**
 * Single source of truth for DOM property/attribute normalization shared by
 * client patching, hydration, and SSR serialization (zero duplicated tables).
 */

export const BOOLEAN_ATTRIBUTES: ReadonlySet<string> = new Set([
  "allowfullscreen",
  "async",
  "autofocus",
  "autoplay",
  "checked",
  "controls",
  "default",
  "defer",
  "disabled",
  "disablepictureinpicture",
  "disableremoteplayback",
  "formnovalidate",
  "hidden",
  "inert",
  "ismap",
  "itemscope",
  "loop",
  "multiple",
  "muted",
  "nomodule",
  "novalidate",
  "open",
  "playsinline",
  "readonly",
  "required",
  "reversed",
  "scoped",
  "seamless",
  "selected",
]);

/** Boolean attributes are present when truthy and absent otherwise, whatever their casing. */
export function isBooleanAttr(attrName: string): boolean {
  return BOOLEAN_ATTRIBUTES.has(attrName.toLowerCase());
}

/** `msTransition` is `-ms-transition`: the one vendor prefix written in lowercase. */
export function cssPropertyName(key: string): string {
  if (key.startsWith("--")) return key;
  return key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`).replace(/^ms-/, "-ms-");
}

/**
 * Whether a `true` / `false` value means anything on this attribute. Elsewhere React writes
 * nothing, so `name={true}` does not become `name=""`.
 */
export function acceptsBoolean(attrName: string, tag: string): boolean {
  return (
    isBooleanAttr(attrName) ||
    isStringBooleanAttr(attrName) ||
    attrName === "capture" ||
    attrName === "download" ||
    tag.includes("-")
  );
}

export const DOM_PROPERTY_ATTRIBUTES: ReadonlySet<string> = new Set([
  "value",
  "checked",
  "selected",
  "selectedIndex",
  "muted",
  "indeterminate",
]);

const REACT_TO_HTML_ATTR: Readonly<Record<string, string>> = {
  acceptCharset: "accept-charset",
  className: "class",
  httpEquiv: "http-equiv",
  htmlFor: "for",
  tabIndex: "tabindex",
  readOnly: "readonly",
  maxLength: "maxlength",
  minLength: "minlength",
  colSpan: "colspan",
  rowSpan: "rowspan",
  contentEditable: "contenteditable",
  crossOrigin: "crossorigin",
  autoComplete: "autocomplete",
  autoFocus: "autofocus",
  autoPlay: "autoplay",
  noValidate: "novalidate",
  formNoValidate: "formnovalidate",
  spellCheck: "spellcheck",
  strokeWidth: "stroke-width",
  strokeLinecap: "stroke-linecap",
  strokeLinejoin: "stroke-linejoin",
  strokeDasharray: "stroke-dasharray",
  strokeDashoffset: "stroke-dashoffset",
  strokeMiterlimit: "stroke-miterlimit",
  strokeOpacity: "stroke-opacity",
  fillRule: "fill-rule",
  fillOpacity: "fill-opacity",
  clipRule: "clip-rule",
  clipPath: "clip-path",
  stopColor: "stop-color",
  stopOpacity: "stop-opacity",
  textAnchor: "text-anchor",
  dominantBaseline: "dominant-baseline",
  fontFamily: "font-family",
  fontSize: "font-size",
  fontWeight: "font-weight",
};

export function isEventPropName(propName: string): boolean {
  if (propName.length < 3 || !propName.startsWith("on")) return false;
  const third = propName.charCodeAt(2);
  return third >= 65 && third <= 90;
}

/**
 * Matches both React camelCase event props (`onClick`) and raw lowercase HTML
 * inline event handler attributes (`onclick`, `onerror`, `onload`, etc.) for
 * SSR and RSC Flight sanitization.
 */
export function isInlineEventAttr(propName: string): boolean {
  // HTML attribute names are case-insensitive: `ONCLICK` is a live handler too.
  return /^on[a-z]/i.test(propName);
}

/** Names that cannot break out of the tag being serialized. */
export function isSafeAttributeName(name: string): boolean {
  return /^[A-Za-z_:\u00C0-\uFFFD][\w.:\-\u00B7\u00C0-\uFFFD]*$/.test(name);
}

export function isSafeTagName(tag: string): boolean {
  return /^[A-Za-z][\w.:-]*$/.test(tag);
}

export function extractEventSpec(propName: string): {
  readonly eventName: string;
  readonly capture: boolean;
} {
  const isCapture =
    propName !== "onGotPointerCapture" &&
    propName !== "onLostPointerCapture" &&
    propName.endsWith("Capture") &&
    propName.length > 9;
  const raw = isCapture ? propName.slice(2, -7) : propName.slice(2);
  return {
    eventName: raw.toLowerCase(),
    capture: isCapture,
  };
}

export function normalizeHtmlAttrName(propName: string): string {
  const mapped = REACT_TO_HTML_ATTR[propName];
  if (mapped !== undefined) return mapped;
  return propName;
}

/**
 * ARIA and boolean-enumerated attributes (e.g. `aria-expanded={false}`, `draggable={false}`,
 * `spellcheck={false}`) must serialize boolean `false`/`true` as `"false"`/`"true"` instead of
 * removing the attribute or emitting an empty string.
 */
export function isStringBooleanAttr(attrName: string): boolean {
  return (
    attrName.startsWith("aria-") ||
    attrName.startsWith("data-") ||
    attrName === "draggable" ||
    attrName === "spellcheck" ||
    attrName === "contenteditable" ||
    attrName === "focusable" ||
    attrName === "value"
  );
}

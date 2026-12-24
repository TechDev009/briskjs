import { HIDDEN_STYLE, type HostConfig, deferReset, isThenable } from "@graftdom/core";
import type { SafePropKey, SafeUrl, SecuritySink, TrustedHtml } from "@graftdom/security";
import {
  DOM_PROPERTY_ATTRIBUTES,
  acceptsBoolean,
  cssPropertyName,
  cssValue,
  extractEventSpec,
  isBooleanAttr,
  isEventPropName,
  isInlineEventAttr,
  isStringBooleanAttr,
  normalizeHtmlAttrName,
} from "@graftdom/shared";
import type { DomEventBridge, DomEventHandler } from "./events.ts";

export type DomHostConfig = HostConfig<Element, Text>;

const asObj = (v: unknown): Readonly<Record<string, unknown>> | undefined =>
  typeof v === "object" && v !== null ? (v as Readonly<Record<string, unknown>>) : undefined;

function applyStyleObject(el: Element, prev: unknown, next: unknown): void {
  const style = (el as HTMLElement).style;
  if (style === undefined) return;
  if (next === HIDDEN_STYLE) {
    style.setProperty("display", "none", "important");
    return;
  }
  const prevStyle = asObj(prev);
  const nextStyle = asObj(next);
  if (prevStyle !== undefined) {
    for (const key in prevStyle) {
      if (Object.hasOwn(prevStyle, key) && !(nextStyle && Object.hasOwn(nextStyle, key))) {
        style.removeProperty(cssPropertyName(key));
      }
    }
  }
  if (nextStyle !== undefined) {
    for (const key in nextStyle) {
      if (!Object.hasOwn(nextStyle, key)) continue;
      const val = nextStyle[key];
      if (prevStyle !== undefined && Object.is(prevStyle[key], val)) continue;
      const prop = cssPropertyName(key);
      if (val == null || typeof val === "boolean" || val === "") style.removeProperty(prop);
      else style.setProperty(prop, cssValue(key, val));
    }
  }
}

function isInvalidValue(v: unknown): boolean {
  return v == null || typeof v === "symbol" || typeof v === "function";
}

function toFormString(v: unknown): string {
  if (typeof v === "object" && v !== null) v.valueOf();
  return String(v);
}

function setControlledValue(el: Element, nextValue: unknown): void {
  const isInvalid = isInvalidValue(nextValue);
  const str = isInvalid ? "" : toFormString(nextValue);
  const t = el.tagName;
  if (t === "INPUT" || t === "TEXTAREA") {
    const input = el as HTMLInputElement | HTMLTextAreaElement;
    // As in React, "1.50" already means 1.5, and rewriting it would stop the user typing.
    const same =
      input.type === "number" &&
      typeof nextValue === "number" &&
      input.value !== "" &&
      Number(input.value) === nextValue;
    if (!same && input.value !== str) {
      const isFocused = el.ownerDocument?.activeElement === el;
      const start = isFocused ? input.selectionStart : null;
      const end = isFocused ? input.selectionEnd : null;
      input.value = str;
      if (isFocused && start !== null && end !== null) {
        try {
          input.setSelectionRange(start, end);
        } catch {
          // Non-text input types (e.g. checkbox, number) do not support setSelectionRange.
        }
      }
    }
    // The attribute (a textarea's text) follows, for `form.reset()` and `[value]` selectors.
    const shown = same ? input.value : str;
    const kept = t === "INPUT" ? input.getAttribute("value") : input.defaultValue;
    if (!isInvalid && kept !== shown) input.defaultValue = shown;
    return;
  }
  if (t === "SELECT") {
    const select = el as HTMLSelectElement;
    if (select.multiple) {
      const targetValues = Array.isArray(nextValue)
        ? nextValue.map((v) => (isInvalidValue(v) ? "" : toFormString(v)))
        : [str];
      for (const opt of select.options) {
        opt.selected = targetValues.includes(opt.value);
      }
      return;
    }
    select.value = str;
    if (isInvalid && select.selectedIndex === -1 && select.options.length > 0) {
      select.selectedIndex = 0;
    }
    return;
  }
  // Everywhere else (option, button, li, progress) `value` is an ordinary attribute.
  if (isInvalid) el.removeAttribute("value");
  else el.setAttribute("value", str);
}

const managedForms = new WeakSet<Element>();
const formActionFns = new WeakMap<Element, (formData: FormData) => unknown>();
const buttonActionFns = new WeakMap<Element, (formData: FormData) => unknown>();

function getActionMap(node: Element, key: string) {
  const t = node.tagName;
  return key === "action" && t === "FORM"
    ? formActionFns
    : key === "formAction" && (t === "BUTTON" || t === "INPUT")
      ? buttonActionFns
      : null;
}

export function isManagedForm(node: unknown): node is HTMLFormElement {
  return managedForms.has(node as Element);
}

export function createDomHostConfig(
  doc: Document,
  security: SecuritySink,
  eventBridge: DomEventBridge,
  flush: () => void = () => {},
): DomHostConfig {
  /** The `value` and `checked` props a field goes back to after an edit state did not accept. */
  const controlled = new WeakMap<Element, { value?: unknown; checked?: unknown }>();

  function restoreField(el: Element): void {
    const props = controlled.get(el);
    if (props === undefined) return;
    if (props.value !== undefined) setControlledValue(el, props.value);
    if (props.checked !== undefined) (el as HTMLInputElement).checked = Boolean(props.checked);
  }

  function restore(el: Element): void {
    if (!controlled.has(el)) return;
    // What the handlers set has to reach the props first.
    flush();
    restoreField(el);
    const input = el as HTMLInputElement;
    if (input.type !== "radio" || input.name === "") return;
    // The browser unchecked another button of the group in order to check this one.
    const scope = input.form ?? (input.getRootNode() as ParentNode);
    for (const other of scope.querySelectorAll<HTMLInputElement>("input[type=radio]")) {
      if (other !== input && other.name === input.name && other.form === input.form) {
        restoreField(other);
      }
    }
  }

  function remember(el: Element, key: "value" | "checked", next: unknown): void {
    const t = el.tagName;
    if (t !== "INPUT" && t !== "TEXTAREA" && t !== "SELECT") return;
    let props = controlled.get(el);
    if (isInvalidValue(next)) {
      if (props !== undefined) props[key] = undefined;
      return;
    }
    if (props === undefined) {
      props = {};
      controlled.set(el, props);
    }
    props[key] = next;
    eventBridge.ct?.(restore);
  }

  function dispatchFormSubmit(form: Element, ev: Event): void {
    if (ev.defaultPrevented) return;
    const submitter = (ev as { readonly submitter?: Element | null }).submitter ?? null;
    let actionFn: ((formData: FormData) => unknown) | undefined;
    let isButtonAction = false;
    if (submitter !== null) {
      const subFn = buttonActionFns.get(submitter);
      if (subFn !== undefined) {
        actionFn = subFn;
        isButtonAction = true;
      } else if (submitter.hasAttribute("formaction")) {
        // Non-function formaction attribute overrides a function <form action>.
        return;
      }
    }
    if (actionFn === undefined) actionFn = formActionFns.get(form);
    if (actionFn === undefined) return;
    ev.preventDefault();
    const FormDataCtor: new (form?: HTMLFormElement, submitter?: HTMLElement | null) => FormData =
      form.ownerDocument?.defaultView?.FormData ?? globalThis.FormData;
    let formData: FormData;
    try {
      formData =
        submitter !== null && !isButtonAction
          ? new FormDataCtor(form as HTMLFormElement, submitter as HTMLElement)
          : new FormDataCtor(form as HTMLFormElement);
    } catch {
      formData = new FormDataCtor(form as HTMLFormElement);
    }
    const res = actionFn(formData);
    const resetForm = (): void => {
      if (typeof (form as HTMLFormElement).reset === "function") {
        deferReset(() => (form as HTMLFormElement).reset());
      }
    };
    if (isThenable(res)) {
      res.then(resetForm, () => {});
    } else {
      resetForm();
    }
  }

  eventBridge.sf?.(dispatchFormSubmit);

  function findNextHydratable(node: Node | null): Element | Text | null {
    for (let cur = node; cur !== null; cur = cur.nextSibling) {
      if (cur.nodeType === 3) return cur as Text;
      if (cur.nodeType !== 1) continue;
      const el = cur as Element;
      const t = el.tagName;
      const p = el.parentNode;
      if (t === "HEAD" && p === doc.documentElement) continue;
      if (t === "INPUT" && (el as HTMLInputElement).type === "hidden") {
        const n = (el as HTMLInputElement).name;
        if (!n || n.startsWith("$ACTION_")) continue;
      }
      if (
        p === doc.body &&
        (t === "SCRIPT" ||
          (t === "DIV" &&
            el.attributes.length === 1 &&
            el.hasAttribute("hidden") &&
            !el.childElementCount &&
            !el.textContent))
      ) {
        continue;
      }
      return el;
    }
    return null;
  }

  return {
    security,

    createElement(tag: string, namespace?: string, props?: Record<string, unknown>): Element {
      // As in React, a client-rendered script never runs, unless it is an async `src` resource.
      // One the parser made counts as already started, so the browser leaves it alone.
      if (
        tag === "script" &&
        namespace === undefined &&
        !(
          props?.["async"] &&
          typeof props["src"] === "string" &&
          !props["onLoad"] &&
          !props["onError"]
        )
      ) {
        const box = doc.createElement("div");
        box.innerHTML = "<script></script>";
        return box.removeChild(box.firstChild as Element);
      }
      const el =
        namespace !== undefined ? doc.createElementNS(namespace, tag) : doc.createElement(tag);
      if (el.tagName === "FORM") managedForms.add(el);
      return el;
    },

    childNamespace(parent: Element): string | undefined {
      const ns = parent.namespaceURI;
      if (ns === "http://www.w3.org/2000/svg") {
        return parent.localName === "foreignObject" ? undefined : ns;
      }
      return ns === "http://www.w3.org/1998/Math/MathML" ? ns : undefined;
    },

    createText(content: string): Text {
      return doc.createTextNode(content);
    },

    setText(node: Text, content: string): void {
      if (node.nodeValue !== content) {
        node.nodeValue = content;
      }
    },

    insertBefore(parent: Element, child: Element | Text, anchor: Element | null): void {
      if (parent.nodeType === 9) {
        if (child.nodeType === 3) return;
        const t = (child as Element).tagName;
        if (child.nodeType === 1 && t !== "HTML") {
          const target = /^(META|LINK|TITLE|STYLE)$/.test(t) ? doc.head : doc.body;
          if (target !== null) {
            target.appendChild(child);
            return;
          }
        }
      }
      // An anchor another library owns can be removed mid-commit, as a focus guard is.
      if (anchor === null || anchor.parentNode !== parent) {
        parent.appendChild(child);
      } else {
        parent.insertBefore(child, anchor);
      }
    },

    removeNode(node: Element | Text): void {
      node.parentNode?.removeChild(node);
    },

    clearChildren(parent: Element): void {
      parent.textContent = "";
    },

    firstChild(parent: Element): Element | Text | null {
      return findNextHydratable(parent.firstChild);
    },

    siblingAfter(node: Element | Text): Element | Text | null {
      return node.nextSibling as Element | Text | null;
    },

    nextSibling(node: Element | Text): Element | Text | null {
      return findNextHydratable(node.nextSibling);
    },

    isMatchingElement(node: Element | Text, tag: string): node is Element {
      const ok =
        node.nodeType === 1 && (node as Element).tagName.toLowerCase() === tag.toLowerCase();
      if (ok && (node as Element).tagName === "FORM") managedForms.add(node as Element);
      return ok;
    },

    rawFirstChild(parent: Element): Element | Text | null {
      return parent.firstChild as Element | Text | null;
    },

    isTextNode(node: Element | Text): node is Text {
      return node.nodeType === 3;
    },

    commentData(node: Element | Text): string | null {
      return node.nodeType === 8 ? node.nodeValue : null;
    },

    setProp(node: Element, key: SafePropKey, prevValue: unknown, nextValue: unknown): void {
      if (key === "className") {
        const type = typeof nextValue;
        if (nextValue == null || type === "boolean" || type === "function") {
          node.removeAttribute("class");
        } else {
          node.setAttribute("class", String(nextValue));
        }
        return;
      }

      if (isEventPropName(key)) {
        const { eventName, capture } = extractEventSpec(key);
        const fn =
          typeof nextValue === "function"
            ? (nextValue as DomEventHandler)
            : nextValue == null
              ? undefined
              : () => {
                  throw new TypeError(
                    `Expected \`${key}\` listener to be a function, instead got a value of \`${typeof nextValue}\` type.`,
                  );
                };
        eventBridge.sh(node, eventName, capture, fn);
        return;
      }

      // `onclick` / `ONCLICK` as attributes would execute their string value.
      if (isInlineEventAttr(key)) return;

      const actionMap = getActionMap(node, key);
      if (actionMap !== null) {
        actionMap.delete(node);
        if (typeof nextValue === "function") {
          node.setAttribute(
            actionMap === formActionFns ? "action" : "formaction",
            "javascript:throw new Error('A React form was unexpectedly submitted. If you called form.submit() manually, consider using form.requestSubmit() instead. If you\\'re trying to use event.stopPropagation() in a submit event handler, consider also calling event.preventDefault().')",
          );
          actionMap.set(node, nextValue as (formData: FormData) => unknown);
          return;
        }
      }

      if (key === "style") {
        applyStyleObject(node, prevValue, nextValue);
        return;
      }

      const t = node.tagName;
      if (key === "value") {
        remember(node, "value", nextValue);
        if (t === "SELECT" && nextValue === undefined) return;
        if (prevValue === undefined || !eventBridge.ic(node)) setControlledValue(node, nextValue);
        return;
      }

      if (key === "defaultValue") {
        const str = nextValue == null ? "" : toFormString(nextValue);
        if (t === "INPUT" || t === "TEXTAREA") {
          (node as HTMLInputElement | HTMLTextAreaElement).defaultValue = str;
        }
        if (prevValue === undefined) setControlledValue(node, nextValue);
        return;
      }

      if (key === "defaultChecked") {
        const checked = Boolean(nextValue);
        (node as HTMLInputElement).defaultChecked = checked;
        if (prevValue === undefined) (node as HTMLInputElement).checked = checked;
        return;
      }

      if (key === "checked" && t === "INPUT") {
        remember(node, "checked", nextValue);
        const input = node as HTMLInputElement;
        input.checked = Boolean(nextValue);
        // As in React, the attribute is written once, when the field is created.
        if (prevValue === undefined && nextValue != null) input.defaultChecked = input.checked;
        return;
      }

      if (DOM_PROPERTY_ATTRIBUTES.has(key)) {
        Reflect.set(
          node,
          key,
          key === "selectedIndex"
            ? typeof nextValue === "number"
              ? nextValue
              : -1
            : Boolean(nextValue),
        );
        return;
      }

      const attrName = normalizeHtmlAttrName(key);
      if (nextValue == null) {
        node.removeAttribute(attrName);
        return;
      }

      if (isStringBooleanAttr(attrName)) {
        node.setAttribute(attrName, String(nextValue));
        return;
      }

      const boolean = isBooleanAttr(attrName);
      const type = typeof nextValue;
      if (
        nextValue === false ||
        (boolean && !nextValue) ||
        type === "function" ||
        type === "symbol" ||
        (type === "boolean" && !acceptsBoolean(attrName, node.localName))
      ) {
        node.removeAttribute(attrName);
        return;
      }

      node.setAttribute(attrName, boolean || nextValue === true ? "" : String(nextValue));
    },

    adoptProp(node: Element, key: SafePropKey, value: unknown): void {
      const name: string = key;
      if (name === "value" || name === "checked") remember(node, name, value);
    },

    setUrlProp(node: Element, key: SafePropKey, safeUrl: SafeUrl): void {
      getActionMap(node, key)?.delete(node);
      if (key === "xlinkHref") {
        node.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", safeUrl);
        return;
      }
      node.setAttribute(normalizeHtmlAttrName(key), safeUrl);
    },

    setTrustedHtml(node: Element, html: TrustedHtml): void {
      node.innerHTML = html;
    },
  };
}

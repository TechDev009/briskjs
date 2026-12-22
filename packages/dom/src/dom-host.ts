import { type HostConfig, deferReset } from "@reactant/core";
import type { SafePropKey, SafeUrl, SecuritySink, TrustedHtml } from "@reactant/security";
import {
  DOM_PROPERTY_ATTRIBUTES,
  acceptsBoolean,
  cssPropertyName,
  extractEventSpec,
  isBooleanAttr,
  isEventPropName,
  isInlineEventAttr,
  isStringBooleanAttr,
  normalizeHtmlAttrName,
} from "@reactant/shared";
import type { DomEventBridge, DomEventHandler } from "./events.ts";

export type DomHostConfig = HostConfig<Element, Text>;

function applyStyleObject(
  el: Element,
  prevStyle: Readonly<Record<string, unknown>> | undefined,
  nextStyle: Readonly<Record<string, unknown>> | undefined,
): void {
  const style = (el as HTMLElement).style;
  if (style === undefined) return;

  if (prevStyle !== undefined) {
    for (const key in prevStyle) {
      if (
        Object.hasOwn(prevStyle, key) &&
        (nextStyle === undefined || !Object.hasOwn(nextStyle, key))
      ) {
        style.removeProperty(cssPropertyName(key));
      }
    }
  }
  if (nextStyle !== undefined) {
    for (const key in nextStyle) {
      if (!Object.hasOwn(nextStyle, key)) continue;
      const val = nextStyle[key];
      if (prevStyle !== undefined && Object.is(prevStyle[key], val)) continue;
      if (val === null || val === undefined || typeof val === "boolean" || val === "")
        style.removeProperty(cssPropertyName(key));
      else style.setProperty(cssPropertyName(key), String(val));
    }
  }
}

/**
 * Updates controlled <input> / <textarea> value while preserving cursor selection
 * when the element currently has focus (prevents cursor jumping to the end).
 */
function isInvalidValue(v: unknown): boolean {
  return v === null || v === undefined || typeof v === "symbol" || typeof v === "function";
}

function toFormString(v: unknown): string {
  if (typeof v === "object" && v !== null) v.valueOf();
  return String(v);
}

function setControlledValue(el: Element, nextValue: unknown): void {
  const isInvalid = isInvalidValue(nextValue);
  const str = isInvalid ? "" : toFormString(nextValue);
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
    const input = el as HTMLInputElement | HTMLTextAreaElement;
    if (input.value === str) return;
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
    return;
  }
  if (el.tagName === "SELECT") {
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
  if (el.tagName === "OPTION") {
    if (isInvalid) {
      el.removeAttribute("value");
    } else {
      (el as HTMLOptionElement).value = str;
    }
  }
}

function setKnownDomProperty(el: Element, key: string, nextValue: unknown): void {
  if (key === "selectedIndex") {
    (el as HTMLSelectElement).selectedIndex = typeof nextValue === "number" ? nextValue : -1;
    return;
  }
  const b = Boolean(nextValue);
  if (key === "checked") (el as HTMLInputElement).checked = b;
  else if (key === "indeterminate") (el as HTMLInputElement).indeterminate = b;
  else if (key === "selected") (el as HTMLOptionElement).selected = b;
  else if (key === "muted") (el as HTMLMediaElement).muted = b;
}

const managedForms = new WeakSet<Element>();
const formActionFns = new WeakMap<Element, (formData: FormData) => unknown>();
const buttonActionFns = new WeakMap<Element, (formData: FormData) => unknown>();

export function isManagedForm(node: unknown): node is HTMLFormElement {
  return (
    typeof node === "object" &&
    node !== null &&
    (node as Node).nodeType === 1 &&
    (node as Element).tagName === "FORM" &&
    managedForms.has(node as Element)
  );
}

export function createDomHostConfig(
  doc: Document,
  security: SecuritySink,
  eventBridge: DomEventBridge,
): DomHostConfig {
  const submitListeners = new WeakMap<Element, EventListener>();

  function clearFormSubmitListener(form: Element): void {
    const prev = submitListeners.get(form);
    if (prev !== undefined) {
      form.removeEventListener("submit", prev);
      submitListeners.delete(form);
    }
  }

  const useDelegatedSubmit = typeof eventBridge.setFormSubmitHandler === "function";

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
    if (
      res !== null &&
      (typeof res === "object" || typeof res === "function") &&
      typeof (res as PromiseLike<unknown>).then === "function"
    ) {
      (res as PromiseLike<unknown>).then(resetForm, () => {});
    } else {
      resetForm();
    }
  }

  if (useDelegatedSubmit) {
    eventBridge.setFormSubmitHandler?.(dispatchFormSubmit);
  }

  function ensureFormSubmitListener(form: Element): void {
    if (useDelegatedSubmit || submitListeners.has(form)) return;
    const listener: EventListener = (ev: Event): void => {
      dispatchFormSubmit(form, ev);
    };
    submitListeners.set(form, listener);
    form.addEventListener("submit", listener);
  }

  function attachButtonSubmitter(node: Element): void {
    const form = (node as HTMLButtonElement).form ?? node.closest("form");
    if (form !== null) ensureFormSubmitListener(form);
  }

  function findNextHydratable(node: Node | null): Element | Text | null {
    for (let cur = node; cur !== null; cur = cur.nextSibling) {
      if (cur.nodeType === 3) return cur as Text;
      if (cur.nodeType !== 1) continue;
      const el = cur as Element;
      const t = el.tagName;
      const p = el.parentNode;
      if (t === "HEAD" && p === doc.documentElement) continue;
      if (t === "INPUT" && el.getAttribute("type") === "hidden" && !el.hasAttribute("name")) {
        continue;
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

    createElement(tag: string, namespace?: string): Element {
      const el =
        namespace !== undefined ? doc.createElementNS(namespace, tag) : doc.createElement(tag);
      if (el.tagName === "FORM") {
        managedForms.add(el);
        ensureFormSubmitListener(el);
      }
      return el;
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
        if (child.nodeType === 1 && (child as Element).tagName !== "HTML") {
          const tag = (child as Element).tagName;
          const target =
            tag === "META" || tag === "LINK" || tag === "TITLE" || tag === "STYLE"
              ? doc.head
              : doc.body;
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
      if (ok && (node as Element).tagName === "FORM") {
        managedForms.add(node as Element);
        ensureFormSubmitListener(node as Element);
      }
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
        if (
          nextValue === null ||
          nextValue === undefined ||
          type === "boolean" ||
          type === "function"
        ) {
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
            : nextValue === null || nextValue === undefined
              ? undefined
              : () => {
                  throw new TypeError(
                    `Expected \`${key}\` listener to be a function, instead got a value of \`${typeof nextValue}\` type.`,
                  );
                };
        eventBridge.setHandler(node, eventName, capture, fn);
        return;
      }

      // `onclick` / `ONCLICK` as attributes would execute their string value.
      if (isInlineEventAttr(key)) return;

      const isFormAction =
        key === "action" && node.tagName === "FORM"
          ? 1
          : key === "formAction" && (node.tagName === "BUTTON" || node.tagName === "INPUT")
            ? 2
            : 0;
      if (isFormAction !== 0) {
        if (isFormAction === 1) {
          formActionFns.delete(node);
          if (typeof nextValue === "function") {
            node.removeAttribute("action");
            formActionFns.set(node, nextValue as (formData: FormData) => unknown);
            ensureFormSubmitListener(node);
            return;
          }
          clearFormSubmitListener(node);
        } else {
          buttonActionFns.delete(node);
          if (typeof nextValue === "function") {
            node.removeAttribute("formaction");
            buttonActionFns.set(node, nextValue as (formData: FormData) => unknown);
            attachButtonSubmitter(node);
            return;
          }
        }
      }

      if (key === "style") {
        applyStyleObject(
          node,
          typeof prevValue === "object" && prevValue !== null
            ? (prevValue as Readonly<Record<string, unknown>>)
            : undefined,
          typeof nextValue === "object" && nextValue !== null
            ? (nextValue as Readonly<Record<string, unknown>>)
            : undefined,
        );
        return;
      }

      if (key === "value") {
        if (node.tagName === "SELECT" && nextValue === undefined) return;
        if (prevValue === undefined || !eventBridge.isComposing(node)) {
          setControlledValue(node, nextValue);
        }
        return;
      }

      if (key === "defaultValue") {
        const str = nextValue === null || nextValue === undefined ? "" : toFormString(nextValue);
        if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") {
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

      if (DOM_PROPERTY_ATTRIBUTES.has(key)) {
        setKnownDomProperty(node, key, nextValue);
        return;
      }

      const attrName = normalizeHtmlAttrName(key);
      if (nextValue === null || nextValue === undefined) {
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

      if (boolean || nextValue === true) {
        node.setAttribute(attrName, "");
        return;
      }

      node.setAttribute(attrName, String(nextValue));
    },

    setUrlProp(node: Element, key: SafePropKey, safeUrl: SafeUrl): void {
      if (key === "action" && node.tagName === "FORM") {
        formActionFns.delete(node);
        clearFormSubmitListener(node);
      } else if (key === "formAction" && (node.tagName === "BUTTON" || node.tagName === "INPUT")) {
        buttonActionFns.delete(node);
      }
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

import { useState } from "react";

export function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [state, setState] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("Copied");
    } catch {
      setState("Select and copy");
    }
    setTimeout(() => setState(""), 1600);
  }
  return (
    <button type="button" className="copy" onClick={copy}>
      {state || label}
    </button>
  );
}

const TOKEN =
  /((?<!:)\/\/.*$)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(import|export|from|default|const|let|await|if|for|of|return|continue|true|false)\b|\b(\d+)\b/gm;
const KINDS = ["comment", "string", "keyword", "number"];

/** Enough highlighting for the short config files shown here. */
export function Code({ source }: { source: string }) {
  const parts: unknown[] = [];
  let at = 0;
  for (const match of source.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > at) parts.push(source.slice(at, index));
    const kind = KINDS[match.slice(1).findIndex((group) => group !== undefined)];
    parts.push(
      <span key={index} className={`tok-${kind}`}>
        {match[0]}
      </span>,
    );
    at = index + match[0].length;
  }
  parts.push(source.slice(at));
  return (
    <pre>
      <code>{parts}</code>
    </pre>
  );
}

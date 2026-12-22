import { describe, expect, it } from "vitest";
import {
  compileJsxFastPath,
  compileListMapFastPath,
  createEngineBundlerAliases,
  createVitePlugin,
} from "./index.ts";

describe("@reactant/compiler fast-path transform & bundler plugin", () => {
  it("hoists pure static JSX templates and extracts dynamic attr/text slots", () => {
    const src = `const view = <div className="card" title={label}>Hello {name}</div>;`;
    const res = compileJsxFastPath(src, {
      filename: "src/Card.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });

    expect(res.fellBackToVdom).toBe(false);
    expect(res.blocks).toHaveLength(1);
    // The comment keeps the parser from merging the two text nodes into one.
    expect(res.blocks[0]?.staticHtmlTemplate).toBe('<div class="card">Hello <!----> </div>');
    expect(res.blocks[0]?.slots).toEqual([
      { kind: "attr", attrName: "title", expression: "label", path: [] },
      { kind: "text", expression: "name", path: [2] },
    ]);
    expect(res.code).toContain("createCompiledBlockVNode(__block_0, [label, name])");
  });

  it("lowers prop spreads and dangerouslySetInnerHTML into explicit block slots and bails on node_modules/cloneElement", () => {
    const withSpread = compileJsxFastPath("<div {...props}>hi</div>", {
      filename: "src/A.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(withSpread.fellBackToVdom).toBe(false);
    expect(withSpread.blocks[0]?.slots).toEqual([
      { kind: "spread", expression: "props", path: [] },
    ]);
    expect(withSpread.code).toContain("createCompiledBlockVNode(__block_0, [props])");

    const withHtml = compileJsxFastPath("<div dangerouslySetInnerHTML={{ __html: html }}></div>", {
      filename: "src/H.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(withHtml.fellBackToVdom).toBe(false);
    expect(withHtml.blocks[0]?.slots).toEqual([
      { kind: "html", expression: "{ __html: html }", path: [] },
    ]);

    const withClone = compileJsxFastPath("cloneElement(el, { a: 1 })", {
      filename: "src/C.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(withClone.fellBackToVdom).toBe(true);

    const inNodeModules = compileJsxFastPath("<div>hi</div>", {
      filename: "node_modules/some-lib/index.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(inNodeModules.fellBackToVdom).toBe(true);
  });

  it("lowers PascalCase components via compileComponentFastPath", async () => {
    const { compileComponentFastPath } = await import("./transform.ts");
    const res = compileComponentFastPath("<Button disabled label={t} {...rest}>Save</Button>", {
      filename: "src/Form.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(res.fellBackToVdom).toBe(false);
    expect(res.count).toBe(1);
    expect(res.code).toBe(`createElement(Button, { disabled: true, label: t, ...rest }, "Save")`);

    const member = compileComponentFastPath(`<Card.Header title="Hi" />`, {
      filename: "src/Form.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(member.fellBackToVdom).toBe(false);
    expect(member.code).toBe(`createElement(Card.Header, { title: "Hi" })`);
  });

  it("composes all fast paths via compileAllFastPaths", async () => {
    const { compileAllFastPaths } = await import("./transform.ts");
    const res = compileAllFastPaths(
      "const l = rows.map((r) => <li key={r.id}>{r.name}</li>); const b = ok ? <span>{a}</span> : <em>{c}</em>; const x = <Badge count={n} />;",
      {
        filename: "src/Page.tsx",
        dev: false,
        optimizeNodeModules: false,
        trustPrimitiveSlots: true,
      },
    );
    expect(res.fellBackToVdom).toBe(false);
    expect(res.lists).toHaveLength(1);
    expect(res.blocks).toHaveLength(2);
    expect(res.componentCount).toBe(1);
    expect(res.code).toContain("createDomCompiledBlockListFactory");
    expect(res.code).toContain("createCompiledBlockVNode");
    expect(res.code).toContain("createElement(Badge, { count: n })");
  });

  it("provides drop-in Vite plugin with React package and RSC aliases", () => {
    const aliases = createEngineBundlerAliases();
    expect(aliases.react).toBe("@reactant/compat");
    expect(aliases["react-dom/client"]).toBe("@reactant/dom/client");
    expect(aliases["react-dom/server.edge"]).toBe("@reactant/dom/server.edge");
    expect(aliases["react-dom/server.browser"]).toBe("@reactant/dom/server.browser");
    expect(aliases["@vitejs/plugin-rsc/rsc/server"]).toBe("@reactant/compat/rsc");
    expect(aliases["@vitejs/plugin-rsc/ssr"]).toBe("@reactant/compat/rsc");
    expect(aliases["@vitejs/plugin-rsc/browser"]).toBe("@reactant/compat/rsc");
    expect(aliases["react-server-dom-webpack/server.edge"]).toBe("@reactant/compat/rsc");
    expect(aliases["react-server-dom-webpack/client.edge"]).toBe("@reactant/compat/rsc");

    const app = "export function App() { return <span id={id}>{String(txt)}</span>; }";
    expect(createVitePlugin().transform(app, "src/App.tsx")).toBeNull();
    const plugin = createVitePlugin({ optimize: true });
    expect(plugin.config()?.resolve.alias).toEqual(aliases);
    expect(plugin.transform(app, "src/App.tsx")?.code).toContain("createCompiledBlockVNode");
    expect(plugin.transform(app, "src/App.tsx", { ssr: true })).toBeNull();
    expect(plugin.transform("const x = 1;", "src/util.ts")).toBeNull();
  });

  it("lowers keyed .map() lists into createDomCompiledBlockListFactory with delegated events", () => {
    const src =
      "const list = rows.map((r) => <li key={r.id} className={r.cls} onClick={r.onSelect}>{r.label}</li>);";
    const res = compileListMapFastPath(src, {
      filename: "src/List.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(res.fellBackToVdom).toBe(false);
    expect(res.lists).toHaveLength(1);
    expect(res.lists[0]?.keyExpression).toBe("r.id");
    expect(res.lists[0]?.staticHtmlTemplate).toBe("<li> </li>");
    expect(res.code).toContain("createDomCompiledBlockListFactory");
    expect(res.code).toContain('{ kind: "event", path: [], eventName: "click" }');

    const unkeyed = compileListMapFastPath("rows.map((r) => <li>{r.label}</li>)", {
      filename: "src/List.tsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(unkeyed.fellBackToVdom).toBe(true);
  });

  it("compiles nested HTML element trees and keyed nested rows with exact DOM childNodes paths", () => {
    const nested = compileJsxFastPath(
      `const row = <tr><td className="id">{id}</td><td><a href={url}>{label}</a></td></tr>;`,
      {
        filename: "src/Row.tsx",
        dev: false,
        optimizeNodeModules: false,
        trustPrimitiveSlots: true,
      },
    );
    expect(nested.fellBackToVdom).toBe(false);
    expect(nested.blocks[0]?.staticHtmlTemplate).toBe(
      '<tr><td class="id"> </td><td><a> </a></td></tr>',
    );
    expect(nested.blocks[0]?.slots).toEqual([
      { kind: "text", expression: "id", path: [0, 0] },
      { kind: "attr", attrName: "href", expression: "url", path: [1, 0] },
      { kind: "text", expression: "label", path: [1, 0, 0] },
    ]);

    const nestedList = compileListMapFastPath(
      "rows.map((r) => (<tr key={r.id}><td>{r.id}</td><td><button onClick={r.onRemove}>{r.label}</button></td></tr>))",
      {
        filename: "src/Table.tsx",
        dev: false,
        optimizeNodeModules: false,
        trustPrimitiveSlots: true,
      },
    );
    expect(nestedList.fellBackToVdom).toBe(false);
    expect(nestedList.lists[0]?.keyExpression).toBe("r.id");
    expect(nestedList.code).toContain('{ kind: "text", path: [0, 0] }');
    expect(nestedList.code).toContain('{ kind: "event", path: [1, 0], eventName: "click" }');
    expect(nestedList.code).toContain('{ kind: "text", path: [1, 0, 0] }');
  });

  it("compiles SVG element trees preserving camelCase attributes and marking isSvg", () => {
    const svg = compileJsxFastPath(
      `const icon = <svg viewBox="0 0 24 24" className="ico"><path d={d} /></svg>;`,
      {
        filename: "src/Icon.tsx",
        dev: false,
        optimizeNodeModules: false,
        trustPrimitiveSlots: true,
      },
    );
    expect(svg.fellBackToVdom).toBe(false);
    expect(svg.blocks[0]?.isSvg).toBe(true);
    expect(svg.blocks[0]?.staticHtmlTemplate).toBe(
      '<svg viewBox="0 0 24 24" class="ico"><path></path></svg>',
    );
    expect(svg.blocks[0]?.slots).toEqual([
      { kind: "attr", attrName: "d", expression: "d", path: [0] },
    ]);
  });

  it("lowers conditional ternary JSX branches into compiled blocks", async () => {
    const { compileConditionalFastPath } = await import("./transform.ts");
    const res = compileConditionalFastPath(
      `const out = ok ? <span className="yes">{a}</span> : <span className="no">{b}</span>;`,
      {
        filename: "src/Toggle.tsx",
        dev: false,
        optimizeNodeModules: false,
        trustPrimitiveSlots: true,
      },
    );
    expect(res.fellBackToVdom).toBe(false);
    expect(res.blocks).toHaveLength(2);
    expect(res.blocks[0]?.staticHtmlTemplate).toBe('<span class="yes"> </span>');
    expect(res.blocks[1]?.staticHtmlTemplate).toBe('<span class="no"> </span>');
    expect(res.code).toContain(
      "ok ? createCompiledBlockVNode(__cond_0, [a]) : createCompiledBlockVNode(__cond_1, [b])",
    );
  });
});

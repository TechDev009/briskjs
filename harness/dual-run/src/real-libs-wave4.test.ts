// @vitest-environment happy-dom
import { ThemeProvider as EmotionThemeProvider, useTheme as useEmotionTheme } from "@emotion/react";
import { createElement } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import { useCombobox } from "downshift";
import i18next from "i18next";
import { I18nextProvider, useTranslation } from "react-i18next";
import { FormattedMessage, IntlProvider, useIntl } from "react-intl";
import Select from "react-select";
import styled, { ThemeProvider } from "styled-components";
import { useImmer } from "use-immer";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 4 (7 CSS-in-JS, i18n, combobox & immer libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched styled-components (ThemeProvider + dynamic styled component)", () => {
    const Badge = styled.div<{ readonly $active?: boolean }>`
      color: ${(p) => (p.$active ? ((p.theme as { accent?: string }).accent ?? "blue") : "gray")};
      font-weight: bold;
    `;

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        ThemeProvider as unknown as (props: never) => unknown,
        { theme: { accent: "rgb(255, 0, 0)" } },
        createElement(
          Badge as unknown as (props: never) => unknown,
          { id: "sc-badge", $active: true },
          "Styled!",
        ),
      ),
    );
    flushSync();

    const el = container.querySelector("#sc-badge");
    expect(el?.textContent).toBe("Styled!");
    expect(el?.className.length).toBeGreaterThan(0);
    root.unmount();
  });

  it("runs unpatched @emotion/react (ThemeProvider + useTheme)", () => {
    function ThemedText(): unknown {
      const theme = useEmotionTheme() as { brand?: string };
      return createElement("span", { id: "em-text" }, theme.brand ?? "none");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        EmotionThemeProvider as unknown as (props: never) => unknown,
        { theme: { brand: "EmotionOK" } },
        createElement(ThemedText, null),
      ),
    );
    flushSync();

    expect(container.querySelector("#em-text")?.textContent).toBe("EmotionOK");
    root.unmount();
  });

  it("runs unpatched react-select (renders control, opens menu, selects option)", () => {
    const options = [
      { value: "react", label: "React" },
      { value: "engine", label: "Engine" },
    ];
    let selected: string | null = null;

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(Select as unknown as (props: never) => unknown, {
        inputId: "rs-input",
        options,
        defaultMenuIsOpen: true,
        onChange: (opt: { value: string } | null) => {
          selected = opt?.value ?? null;
        },
      }),
    );
    flushSync();

    expect(container.textContent).toContain("React");
    expect(container.textContent).toContain("Engine");

    const engineOpt = Array.from(container.querySelectorAll('[id*="-option-"]')).find(
      (el) => el.textContent === "Engine",
    ) as HTMLElement | undefined;
    expect(engineOpt).toBeDefined();
    engineOpt?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    expect(selected).toBe("engine");
    root.unmount();
  });

  it("runs unpatched downshift (useCombobox open + select item)", () => {
    const items = ["Apple", "Banana", "Cherry"];
    let picked = "";

    function FruitCombo(): unknown {
      const { isOpen, getInputProps, getMenuProps, getItemProps, getToggleButtonProps } =
        useCombobox({
          items,
          onSelectedItemChange: ({ selectedItem }) => {
            picked = selectedItem ?? "";
          },
        });
      return createElement(
        "div",
        null,
        createElement("input", { ...getInputProps({ id: "ds-input" }) }),
        createElement(
          "button",
          { type: "button", ...getToggleButtonProps(), id: "ds-toggle" },
          "Toggle",
        ),
        createElement(
          "ul",
          { ...getMenuProps({ id: "ds-menu" }) },
          isOpen
            ? items.map((item, index) =>
                createElement(
                  "li",
                  { key: item, className: "ds-item", ...getItemProps({ item, index }) },
                  item,
                ),
              )
            : null,
        ),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(FruitCombo, null));
    flushSync();

    expect(container.querySelectorAll(".ds-item").length).toBe(0);
    (container.querySelector("#ds-toggle") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    flushSync();

    const listItems = container.querySelectorAll(".ds-item");
    expect(listItems.length).toBe(3);
    (listItems[1] as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    expect(picked).toBe("Banana");
    root.unmount();
  });

  it("runs unpatched react-i18next + i18next (useTranslation + live language switch)", async () => {
    const instance = i18next.createInstance();
    await instance.init({
      lng: "en",
      resources: {
        en: { translation: { greet: "Hello" } },
        es: { translation: { greet: "Hola" } },
      },
    });

    function Greeting(): unknown {
      const { t } = useTranslation();
      return createElement("p", { id: "i18n-msg" }, t("greet"));
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        I18nextProvider as unknown as (props: never) => unknown,
        { i18n: instance },
        createElement(Greeting, null),
      ),
    );
    flushSync();
    expect(container.querySelector("#i18n-msg")?.textContent).toBe("Hello");

    await instance.changeLanguage("es");
    flushSync();
    expect(container.querySelector("#i18n-msg")?.textContent).toBe("Hola");
    root.unmount();
  });

  it("runs unpatched react-intl (IntlProvider + FormattedMessage + useIntl)", () => {
    function PriceBanner(): unknown {
      const intl = useIntl();
      return createElement(
        "div",
        { id: "intl-box" },
        createElement(FormattedMessage as unknown as (props: never) => unknown, {
          id: "welcome",
          values: { name: "Ada" },
        }),
        ` (${intl.formatNumber(1234)})`,
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        IntlProvider as unknown as (props: never) => unknown,
        { locale: "en-US", messages: { welcome: "Welcome, {name}" } },
        createElement(PriceBanner, null),
      ),
    );
    flushSync();

    expect(container.querySelector("#intl-box")?.textContent).toBe("Welcome, Ada (1,234)");
    root.unmount();
  });

  it("runs unpatched use-immer + immer (draft mutation updates DOM)", () => {
    function TodoList(): unknown {
      const [items, updateItems] = useImmer<string[]>(["one"]);
      return createElement(
        "div",
        null,
        createElement(
          "button",
          {
            id: "immer-add",
            onClick: () =>
              updateItems((draft) => {
                draft.push("two");
              }),
          },
          "Add",
        ),
        createElement("span", { id: "immer-out" }, items.join(",")),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(TodoList, null));
    flushSync();
    expect(container.querySelector("#immer-out")?.textContent).toBe("one");

    (container.querySelector("#immer-add") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    flushSync();
    expect(container.querySelector("#immer-out")?.textContent).toBe("one,two");
    root.unmount();
  });
});

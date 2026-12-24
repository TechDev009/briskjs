import { css } from "@emotion/react";
import { useForm as useTanForm } from "@tanstack/react-form";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { tableFeatures, useTable } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useFormik } from "formik";
import i18next from "i18next";
import { parseAsInteger, useQueryState } from "nuqs";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { useRef, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Helmet, HelmetProvider } from "react-helmet-async";
import { useForm } from "react-hook-form";
import { I18nextProvider, initReactI18next, useTranslation } from "react-i18next";
import { FormattedDate, FormattedNumber, IntlProvider } from "react-intl";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import useWebSocketModule from "react-use-websocket";
import { Virtuoso } from "react-virtuoso";
import { List } from "react-window";
import { Bar, BarChart, XAxis, YAxis } from "recharts";
import styled from "styled-components";
import useSWR from "swr";
import { Link as WLink, Route as WRoute, Router as WRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { demo } from "./demo.js";

// CommonJS default export: under "type": "module" the import is the whole module object.
const useWebSocket = useWebSocketModule.default ?? useWebSocketModule;
const SALES = [
  { m: "Jan", v: 12 },
  { m: "Feb", v: 19 },
  { m: "Mar", v: 8 },
];
const client = new QueryClient();
const features = tableFeatures({});
const columns = [
  { accessorKey: "m", header: "Month" },
  { accessorKey: "v", header: "Sales" },
];
const i18n = i18next.createInstance();
i18n.use(initReactI18next).init({
  lng: "en",
  initAsync: false,
  resources: { en: { translation: { hello: "Hello, {{name}}" } } },
});
const plain = i18next.createInstance();
plain.init({
  lng: "en",
  initAsync: false,
  resources: {
    en: { translation: { files_one: "{{count}} file", files_other: "{{count}} files" } },
  },
});
const Badge = styled.span`
  background: #2563eb;
  color: white;
  padding: 4px 10px;
  border-radius: 999px;
`;
const WindowRow = ({ index, style }) => <div style={style}>Item {index}</div>;

function Query() {
  const { data } = useQuery({ queryKey: ["user"], queryFn: async () => "Ada" });
  return <p>{data ? `Loaded ${data}` : "Loading"}</p>;
}
function Translated() {
  return <p>{useTranslation().t("hello", { name: "Ada" })}</p>;
}
function Boom() {
  throw new Error("Widget failed");
}
function Page() {
  const [page, setPage] = useQueryState("page", parseAsInteger.withDefault(1));
  return (
    <button type="button" id="t" onClick={() => setPage(page + 1)}>
      Page {page}
    </button>
  );
}
const next = ["click", "#t"];

export const demos = [
  demo("@tanstack/react-query", () => (
    <QueryClientProvider client={client}>
      <Query />
    </QueryClientProvider>
  )),
  demo("swr", () => {
    const { data } = useSWR("user", async () => "Ada");
    return <p>{data ? `Loaded ${data}` : "Loading"}</p>;
  }),
  demo("@tanstack/react-table", () => {
    const table = useTable({ features, columns, data: SALES });
    return (
      <table>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th key={header.id}>
                  <table.FlexRender header={header} />
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}>
              {row.getAllCells().map((cell) => (
                <td key={cell.id}>
                  <table.FlexRender cell={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }),
  demo("@tanstack/react-virtual", () => {
    const ref = useRef(null);
    const rows = useVirtualizer({
      count: 1000,
      getScrollElement: () => ref.current,
      estimateSize: () => 22,
    });
    return (
      <div ref={ref} style={{ height: 110, overflow: "auto" }}>
        <div style={{ height: rows.getTotalSize(), position: "relative" }}>
          {rows.getVirtualItems().map((r) => (
            <div key={r.key} style={{ position: "absolute", top: r.start, height: r.size }}>
              Row {r.index}
            </div>
          ))}
        </div>
      </div>
    );
  }),
  demo("react-window", () => (
    <List
      rowComponent={WindowRow}
      rowCount={1000}
      rowHeight={22}
      rowProps={{}}
      style={{ height: 110, width: 220 }}
    />
  )),
  demo("react-virtuoso", () => (
    <Virtuoso
      style={{ height: 110 }}
      totalCount={1000}
      initialItemCount={5}
      fixedItemHeight={22}
      itemContent={(i) => <div style={{ height: 22 }}>Item {i}</div>}
    />
  )),
  demo("recharts", () => (
    <BarChart width={260} height={140} data={SALES}>
      <XAxis dataKey="m" />
      <YAxis width={28} />
      <Bar dataKey="v" fill="#2563eb" isAnimationActive={false} />
    </BarChart>
  )),
  demo(
    "react-hook-form",
    () => {
      const {
        register,
        handleSubmit,
        formState: { errors },
      } = useForm();
      return (
        <form noValidate onSubmit={handleSubmit(() => {})}>
          <input {...register("email", { required: "Email is required" })} aria-label="Email" />
          <button type="submit" id="t">
            Join
          </button>
          <p>{errors.email?.message}</p>
        </form>
      );
    },
    next,
  ),
  demo(
    "formik",
    () => {
      const form = useFormik({ initialValues: { name: "" }, onSubmit: () => {} });
      return (
        <form>
          <input id="q" name="name" value={form.values.name} onChange={form.handleChange} />
          <p>Hello {form.values.name}</p>
        </form>
      );
    },
    ["type", "#q", "Ada"],
  ),
  demo(
    "@tanstack/react-form",
    () => {
      const form = useTanForm({ defaultValues: { name: "" } });
      return (
        <form.Field name="name">
          {(field) => (
            <>
              <input
                id="q"
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
              />
              <p>Hello {field.state.value}</p>
            </>
          )}
        </form.Field>
      );
    },
    ["type", "#q", "Ada"],
  ),
  demo(
    "react-router",
    () => (
      <MemoryRouter>
        <Link to="/about" id="t">
          About
        </Link>
        <Routes>
          <Route path="/" element={<p>Home page</p>} />
          <Route path="/about" element={<p>About page</p>} />
        </Routes>
      </MemoryRouter>
    ),
    next,
  ),
  demo(
    "wouter",
    () => {
      const [location] = useState(() => memoryLocation({ path: "/" }));
      return (
        <WRouter hook={location.hook}>
          <WLink href="/about" id="t">
            About
          </WLink>
          <WRoute path="/">Home page</WRoute>
          <WRoute path="/about">About page</WRoute>
        </WRouter>
      );
    },
    next,
  ),
  demo(
    "nuqs",
    () => (
      <NuqsTestingAdapter hasMemory>
        <Page />
      </NuqsTestingAdapter>
    ),
    next,
  ),
  demo("i18next", () => <p>{plain.t("files", { count: 3 })}</p>),
  demo("react-i18next", () => (
    <I18nextProvider i18n={i18n}>
      <Translated />
    </I18nextProvider>
  )),
  demo("react-intl", () => (
    <IntlProvider locale="de-DE" timeZone="UTC">
      <p>
        <FormattedNumber value={1234.5} style="currency" currency="EUR" />
      </p>
      <p>
        <FormattedDate value={Date.UTC(2026, 0, 15)} dateStyle="long" />
      </p>
    </IntlProvider>
  )),
  demo("react-helmet-async", () => (
    <HelmetProvider>
      <Helmet>
        <title>Set by Helmet</title>
      </Helmet>
      <p>The frame title is set from here.</p>
    </HelmetProvider>
  )),
  demo("react-use-websocket", () => {
    const { readyState } = useWebSocket(null);
    return <p>Socket state: {readyState}</p>;
  }),
  demo("react-error-boundary", () => (
    <ErrorBoundary fallbackRender={({ error }) => <p role="alert">{error.message}</p>}>
      <Boom />
    </ErrorBoundary>
  )),
  demo("styled-components", () => <Badge>Styled</Badge>),
  demo("@emotion/react", () => (
    <span
      css={css`
        background: #db2777;
        color: white;
        padding: 4px 10px;
        border-radius: 999px;
      `}
    >
      Emotion
    </span>
  )),
];

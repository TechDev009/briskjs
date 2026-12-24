import { NAME } from "./data.ts";
import gallery from "./gallery/results.json";

export type Status = "same" | "pixels" | "dom" | "error" | "react-error";
export type Result = { status: Status; detail?: string };
export type Library = {
  lib: string;
  category: string;
  version: string;
  chromium: Result;
  firefox: Result;
};

export const LIBRARY_RESULTS = gallery.results as Library[];
export const CHECKED = gallery.date;
export const identical = (row: Library) =>
  row.chromium.status === "same" && row.firefox.status === "same";

export const STATUS_LABELS: Record<Status, string> = {
  same: "identical",
  pixels: "pixels differ",
  dom: "DOM differs",
  error: "errors",
  "react-error": "demo fails on React too",
};

export function Badges({ row }: { row: Library }) {
  return (
    <span className="badges">
      {(["chromium", "firefox"] as const).map((engine) => (
        <span key={engine} className={`badge badge-${row[engine].status}`}>
          {engine === "chromium" ? "Chromium" : "Firefox"}: {STATUS_LABELS[row[engine].status]}
        </span>
      ))}
    </span>
  );
}

const SIDES = [
  ["react", "React 19"],
  ["graftdom", NAME],
] as const;

/** The same demo source running twice, live: on React 19 and on Graftdom. */
export function Pair({ row }: { row: Library }) {
  return (
    <div className="pair">
      {SIDES.map(([impl, label]) => (
        <figure key={impl}>
          <figcaption>{label}</figcaption>
          <iframe
            title={`${row.lib} on ${label}`}
            src={`gallery/frame.html?impl=${impl}&c=${row.category}&d=${encodeURIComponent(row.lib)}`}
          />
        </figure>
      ))}
    </div>
  );
}

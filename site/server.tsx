import { renderToString } from "react-dom/server";
import { App } from "./app.tsx";
import { Gallery } from "./gallery-page.tsx";
import { Tests } from "./tests-page.tsx";

export const html: string = renderToString(<App />);
export const galleryHtml: string = renderToString(<Gallery />);
export const testsHtml: string = renderToString(<Tests />);

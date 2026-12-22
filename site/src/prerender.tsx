import { renderToString } from "preact-render-to-string";
import { App } from "./App.tsx";
import type { FirstView } from "./data.ts";

export const renderPage = (view: FirstView) => renderToString(<App {...view} />);

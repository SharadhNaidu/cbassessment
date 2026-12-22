import { hydrate } from "preact";
import { App } from "./App.tsx";
import { readFirstView } from "./data.ts";
import "./styles.css";

hydrate(<App {...readFirstView()} />, document.getElementById("app")!);

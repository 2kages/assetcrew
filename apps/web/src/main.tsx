import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./devReload";
import "./styles.css";

/** The online demo puts its bar above every page; undefined in every other build (see api/client.ts). */
const DemoFrame = import.meta.env.MODE === "demo" ? lazy(() => import("./fixtures/demo/DemoFrame")) : undefined;

createRoot(document.getElementById("root")!).render(<StrictMode>{DemoFrame ? <Suspense><DemoFrame><App /></DemoFrame></Suspense> : <App />}</StrictMode>);

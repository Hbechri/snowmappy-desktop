import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles.css";
import "./setup.css";
import { Setup } from "./Setup";

// the system's theme: the setup has no settings of its own
document.documentElement.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Setup />
  </StrictMode>,
);

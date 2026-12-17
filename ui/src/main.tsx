import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadIconTheme } from "./theme/icons";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Icon lookup tables load in the background; default icons show until they arrive.
void loadIconTheme();

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import "./styles/themes.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/theme-picker.css";
import "./styles/pages-overview.css";
import "./styles/pages-channels.css";
import "./styles/pages-compose.css";
import "./styles/pages-queue.css";
import "./styles/pages-library.css";
import "./styles/pages-history.css";
import "./styles/pages-settings.css";
import "./styles/responsive.css";
import App from "./App";
import { applyTheme, loadStoredTheme } from "./lib/themes";

// Apply the saved theme before the first paint so there is no flash of the default palette.
applyTheme(loadStoredTheme());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

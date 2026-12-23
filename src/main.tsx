import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "@fontsource-variable/inter";
import "@/components/arc/foundation.css";
import "@/styles/notula.css";
import { startAppearance } from "@/lib/appearance";
import { startUpdates } from "@/lib/update";
import { App } from "./App";

startAppearance();
startUpdates();

// Asks the browser not to clear this app's data (meetings, settings) when storage runs low or it goes unused.
void navigator.storage?.persist?.().catch(() => undefined);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./theme";
import { listenToServiceWorker } from "./notifications";

// iOS Safari applies :active (the press feedback, spec 015) only when the page listens for touches.
document.addEventListener("touchstart", () => {}, { passive: true });

listenToServiceWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

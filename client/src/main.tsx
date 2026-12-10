import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./theme";
import { listenToServiceWorker } from "./notifications";

// iOS Safari applies :active (the press feedback, spec 015) only when the page listens for touches.
document.addEventListener("touchstart", () => {}, { passive: true });

// App, not web page (spec 017): iOS lifts links and images on long press + move and shows the URL.
// The app has no drag and drop, so cancel every drag that does not start in a text field.
document.addEventListener(
  "dragstart",
  (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
    e.preventDefault();
  },
  { capture: true },
);

listenToServiceWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

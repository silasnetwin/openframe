import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { useEditor } from "./store/editor";
import "./styles.css";

// Debug-Hook für Entwicklung und Agenten-Verifikation (nur im Dev-Build).
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__openframe = useEditor;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

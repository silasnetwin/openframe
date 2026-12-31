import { useEffect } from "react";
import { useEditor } from "./store/editor";
import { useKeyboardShortcuts } from "./hooks/useKeyboard";
import { useLiveBridge } from "./hooks/useLiveBridge";
import { Toolbar } from "./components/Toolbar";
import { TitleBar } from "./components/TitleBar";
import { LeftSidebar } from "./components/LeftSidebar";
import { Canvas } from "./components/Canvas";
import { Inspector } from "./components/Inspector";
import { ContextMenu } from "./components/ContextMenu";
import { ConflictDialog } from "./components/ConflictDialog";

function BootScreen({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 bg-canvas text-center">
      <img src="/logo.svg" alt="OpenFrame" className="h-14 w-14" draggable={false} />
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-text">OpenFrame</h1>
        <p className="mt-1 text-[12px] text-muted">Lokales Design &amp; Prototyping</p>
      </div>
      {error ? (
        <div className="max-w-sm rounded-xl border border-danger/30 bg-danger/10 p-3 text-[11px] leading-relaxed text-danger">
          {error}
          <button
            onClick={onRetry}
            className="mt-2 block w-full rounded-md border border-danger/30 py-1.5 transition-colors hover:bg-danger/10"
          >
            Erneut versuchen
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-[11px] text-muted">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-line border-t-accent" />
          Lade Projekte…
        </div>
      )}
    </div>
  );
}

export default function App() {
  const booted = useEditor((s) => s.booted);
  const doc = useEditor((s) => s.doc);
  const bootError = useEditor((s) => s.bootError);
  const retryBootstrap = useEditor((s) => s.retryBootstrap);
  const projectId = useEditor((s) => s.projectId);
  const bootstrap = useEditor((s) => s.bootstrap);

  useKeyboardShortcuts();
  useLiveBridge(projectId);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    const syncProject = () => void useEditor.getState().syncProjectFromUrl();
    const history = window.history;
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;
    const notifyLocationChange = () => window.dispatchEvent(new Event("openframe:urlchange"));

    history.pushState = ((...args: Parameters<History["pushState"]>) => {
      originalPushState.apply(history, args);
      notifyLocationChange();
    }) as History["pushState"];
    history.replaceState = ((...args: Parameters<History["replaceState"]>) => {
      originalReplaceState.apply(history, args);
      notifyLocationChange();
    }) as History["replaceState"];

    window.addEventListener("popstate", syncProject);
    window.addEventListener("hashchange", syncProject);
    window.addEventListener("openframe:urlchange", syncProject);
    return () => {
      window.removeEventListener("popstate", syncProject);
      window.removeEventListener("hashchange", syncProject);
      window.removeEventListener("openframe:urlchange", syncProject);
      history.pushState = originalPushState;
      history.replaceState = originalReplaceState;
    };
  }, []);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void useEditor.getState().saveNow();
    };
    const onBeforeUnload = () => {
      void useEditor.getState().saveNow();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  if (!booted || !doc)
    return (
      <div className="flex h-full flex-col">
        <TitleBar />
        <BootScreen error={bootError} onRetry={retryBootstrap} />
      </div>
    );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-canvas text-text">
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <LeftSidebar />
        <Canvas />
        <Inspector />
      </div>
      <ContextMenu />
      <ConflictDialog />
    </div>
  );
}

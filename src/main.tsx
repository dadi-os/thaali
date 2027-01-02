import React from "react";
import ReactDOM from "react-dom/client";
import { MotionConfig } from "motion/react";
import { initApi } from "./shared/api";
import { prepareTarget } from "./shared/desktop/os";
import { installUiLog } from "./shared/desktop/uiLog";
import { installInteraction } from "./shared/interaction";
import { installScrollEdges } from "./shared/interaction/scrollEdges";
import { loadMarkFont } from "./shared/lib/fonts";
import { RootFailure } from "./shared/states/RootFailure";
import "./shared/theme/index.css";

async function bootOverlay(id: string): Promise<void> {
  await Promise.all([prepareTarget(), loadMarkFont()]);
  const { Overlay } = await import("./overlay/Overlay");
  installScrollEdges();
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <MotionConfig reducedMotion="user">
      <Overlay id={id} />
    </MotionConfig>,
  );
}

async function boot(): Promise<void> {
  const overlay = new URLSearchParams(window.location.search).get("overlay");
  if (overlay !== null) {
    await bootOverlay(overlay);
    return;
  }
  await Promise.all([initApi(), prepareTarget(), loadMarkFont()]);
  installUiLog();
  installInteraction();
  if (import.meta.env.DEV && (window as Window & { __still?: boolean }).__still === true) {
    const { MotionGlobalConfig } = await import("motion/react");
    MotionGlobalConfig.skipAnimations = true;
  }
  const root = ReactDOM.createRoot(document.getElementById("root")!);
  const gallery = import.meta.env.DEV ? await import("./dev/gallery") : null;
  const galleryCase = gallery === null ? null : gallery.readGalleryCase(window.location.search);
  if (gallery !== null && galleryCase !== null) {
    root.render(
      <React.StrictMode>
        <gallery.Gallery id={galleryCase} />
      </React.StrictMode>,
    );
    return;
  }
  if (import.meta.env.DEV) {
    (await import("./dev/webLatency")).installWebLatency();
    (await import("./dev/multiView")).installMultiView();
  }
  const { default: App } = await import("./App");
  root.render(
    <React.StrictMode>
      <MotionConfig reducedMotion="user">
        <RootFailure>
          <App />
        </RootFailure>
      </MotionConfig>
    </React.StrictMode>,
  );
}

boot().then(
  () => document.documentElement.setAttribute("data-booted", ""),
  (error: unknown) => window.__dadiRecovery?.show(error instanceof Error ? error.message : String(error)),
);

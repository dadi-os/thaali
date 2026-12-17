import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { RISE } from "../../motion";
import { ChatSidebar } from "../../../features/chat";
import { PageRegion, TabModal, WebSidebar } from "../../../features/web";
import { TakeoverModal } from "../../../features/agents/takeover";
import { FileModalHost } from "../../components/Files";
import { ForgetDeviceDialog } from "../../../features/onboarding/ForgetDevice";
import { OfflinePill } from "./OfflinePill";
import { Onboarding, type BootState } from "../../../features/onboarding";
import { ProvisionOverlay } from "../../../features/onboarding/ProvisionOverlay";
import { FieldBloom } from "../FieldBloom";
import { PowerButton } from "./PowerButton";
import { TitleBar } from "./TitleBar";
import { useShortcut } from "../../interaction/shortcuts";
import { ContextMenuHost } from "../../overlay/ContextMenuHost";
import { TooltipHost } from "../../overlay/Tooltip";
import { Toaster } from "./Toaster";
import { bootstrapMesh } from "../../../contexts/connection";
import { useConnection } from "../../hooks/useConnection";
import { useActivityToasts } from "../../../features/chat/useActivityToasts";
import { useDesktopTray } from "../../desktop/useDesktopTray";
import { useEvents } from "../../hooks/useEvents";
import { useLiveQueries } from "../../hooks/useLiveQueries";
import { useDeviceRemote } from "../../desktop/useDeviceRemote";
import { useNeedsProvisioning } from "../../../features/onboarding/useNeedsProvisioning";
import { requestDock } from "../../../contexts/dock";
import { usingMesh } from "../../api";
import { ErrorBoundary } from "../../states/ErrorBoundary";

/** Settles launch's read of the saved setup code into a boot state. Reading is retried by `bootstrapMesh`, so it only ever settles ready. */
function settleBoot(run: Promise<void>, set: (boot: BootState) => void): void {
  void run.then(() => set({ status: "ready" }));
}

/**
 * Persistent chrome. Desktop: short title bar + chat rail + widget outlet.
 * Until this device is on dadi (launch, first run, off, joining, failed) onboarding covers
 * the rail and the outlet under the title bar.
 */
export function AppShell() {
  const { link } = useConnection();
  const location = useLocation();
  const navigate = useNavigate();
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [forgetOpen, setForgetOpen] = useState(false);
  const needsProvisioning = useNeedsProvisioning();
  const [boot, setBoot] = useState<BootState>({ status: usingMesh ? "pending" : "ready" });

  useEvents();
  useLiveQueries();
  useActivityToasts();
  useDeviceRemote();
  useDesktopTray({
    onProvision: () => {
      setProvisionOpen(true);
    },
    onForget: () => {
      setForgetOpen(true);
    },
  });

  useEffect(() => {
    settleBoot(bootstrapMesh(), setBoot);
  }, []);

  useShortcut("mod+k", requestDock);

  const showOnboarding = usingMesh && (boot.status !== "ready" || needsProvisioning || link !== "connected");

  return (
    <div className="relative isolate flex h-full flex-col overflow-hidden">
      <div aria-hidden className="absolute inset-0 -z-10">
        <FieldBloom />
      </div>
      <TitleBar wordmark={!showOnboarding} notice={<OfflinePill />} power={usingMesh && !showOnboarding ? <PowerButton /> : null} onHome={() => navigate("/")} />

      <div className="relative flex min-h-0 flex-1">
        {/* One wrapper, one CSS transition (blur and opacity together, 560 ms) each way: the app blurs out gradually when the mark screen takes over, and resolves in from blur to sharp when it connects. Interruptible; reduced motion cross-fades. */}
        <div className="app-resolve" data-away={showOnboarding ? "" : undefined} inert={showOnboarding}>
        <ChatSidebar />

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <ErrorBoundary key={location.pathname} label={location.pathname === "/" ? "Home" : location.pathname.slice(1)}>
            <motion.div key={location.pathname} style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0 }} {...RISE}>
              <Outlet />
            </motion.div>
          </ErrorBoundary>
          <PageRegion />
        </div>
        <WebSidebar />
        </div>

        <AnimatePresence>
          {showOnboarding ? (
            <Onboarding key="onboarding" boot={boot} />
          ) : null}
        </AnimatePresence>
      </div>
      <TakeoverModal />
      <TabModal />
      <FileModalHost />
      <Toaster />
      <ContextMenuHost />
      <TooltipHost />
      <ProvisionOverlay
        open={provisionOpen}
        onClose={() => setProvisionOpen(false)}
      />
      <ForgetDeviceDialog open={forgetOpen} onClose={() => setForgetOpen(false)} />
    </div>
  );
}

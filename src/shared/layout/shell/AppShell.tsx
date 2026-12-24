import { useEffect, useState } from "react";
import { useLocation, useNavigate, useOutlet } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { PAGE } from "../../motion";
import { ChatSidebar } from "../../../features/chat";
import { PageRegion, WebSidebar } from "../../../features/web";
import { TakeoverModal } from "../../../features/agents/takeover";
import { BoxLinkHost } from "../../../features/web/file";
import { ForgetDeviceDialog } from "../../../features/onboarding/ForgetDevice";
import { StatusLights } from "./StatusLights";
import { Onboarding, type BootState } from "../../../features/onboarding";
import { ProvisionOverlay } from "../../../features/onboarding/ProvisionOverlay";
import { FieldBloom } from "../FieldBloom";
import { PowerButton } from "./PowerButton";
import { TitleBar } from "./TitleBar";
import { ContextMenuHost } from "../../overlay/ContextMenuHost";
import { TooltipHost } from "../../overlay/Tooltip";
import { Toaster } from "./Toaster";
import { PromptHost } from "./PromptHost";
import { bootstrapMesh } from "../../../contexts/connection";
import { useConnection } from "../../hooks/useConnection";
import { startToastDelivery } from "../../desktop/toastDelivery";
import { useUndoKeys } from "../../interaction/undoKeys";
import { startLayered } from "../../desktop/layered";
import { watchLayers } from "../../desktop/layers";
import { useDesktopMenu } from "../../desktop/useDesktopMenu";
import { SkewBanner } from "./SkewBanner";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { useEvents } from "../../hooks/useEvents";
import { useLiveQueries } from "../../hooks/useLiveQueries";
import { useDeviceRemote } from "../../desktop/useDeviceRemote";
import { useNeedsProvisioning } from "../../../features/onboarding/useNeedsProvisioning";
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
  const outlet = useOutlet();
  const navigate = useNavigate();
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [forgetOpen, setForgetOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const needsProvisioning = useNeedsProvisioning();
  const [boot, setBoot] = useState<BootState>({ status: usingMesh ? "pending" : "ready" });

  useEvents();
  useLiveQueries();
  useUndoKeys();
  useEffect(() => startToastDelivery(), []);
  useDeviceRemote();
  useEffect(() => {
    void startLayered();
    return watchLayers();
  }, []);
  useDesktopMenu({
    onShortcuts: () => setShortcutsOpen(true),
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

  const showOnboarding = usingMesh && (boot.status !== "ready" || needsProvisioning || link !== "connected");

  return (
    <div className="relative isolate flex h-full flex-col overflow-hidden">
      <div aria-hidden className="absolute inset-0 -z-10">
        <FieldBloom />
      </div>
      <TitleBar wordmark={!showOnboarding} status={<StatusLights />} power={usingMesh && !showOnboarding ? <PowerButton /> : null} onHome={() => navigate("/")} />

      <SkewBanner />
      <div className="relative flex min-h-0 flex-1">
        {/* One wrapper, one CSS transition (blur and opacity together, 560 ms) each way: the app blurs out gradually when the mark screen takes over, and resolves in from blur to sharp when it connects. Interruptible; reduced motion cross-fades. */}
        <div className="app-resolve" data-away={showOnboarding ? "" : undefined} inert={showOnboarding}>
        <ErrorBoundary label="The chat sidebar" reload>
          <ChatSidebar />
        </ErrorBoundary>

        <div data-content="" className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* The page leaves as it came (PAGE, reversed) before the next arrives. `useOutlet` hands over the outgoing page's element, so it keeps its own route while it fades; its boundary is inside it so a crashed page resets with the route. */}
          <AnimatePresence mode="wait">
            <motion.div key={location.pathname} style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0 }} {...PAGE}>
              <ErrorBoundary reload label={location.pathname === "/" ? "Home" : location.pathname.slice(1)}>
                {outlet}
              </ErrorBoundary>
            </motion.div>
          </AnimatePresence>
          <ErrorBoundary label="The browser" reload>
            <PageRegion />
          </ErrorBoundary>
        </div>
        <ErrorBoundary label="The browser sidebar" reload>
          <WebSidebar />
        </ErrorBoundary>
        </div>

        <AnimatePresence>
          {showOnboarding ? (
            <Onboarding key="onboarding" boot={boot} />
          ) : null}
        </AnimatePresence>
      </div>
      <TakeoverModal />
      <BoxLinkHost />
      <Toaster />
      <PromptHost />
      <ContextMenuHost />
      <TooltipHost />
      <ProvisionOverlay
        open={provisionOpen}
        onClose={() => setProvisionOpen(false)}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <ForgetDeviceDialog open={forgetOpen} onClose={() => setForgetOpen(false)} />
    </div>
  );
}

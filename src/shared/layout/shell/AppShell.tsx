import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { EASE, RISE } from "../../motion";
import { ChatSidebar } from "../../../features/chat";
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

  const reduce = useReducedMotion() ?? false;
  const showOnboarding = usingMesh && (boot.status !== "ready" || needsProvisioning || link !== "connected");

  return (
    <div className="relative isolate flex h-full flex-col overflow-hidden">
      <div aria-hidden className="absolute inset-0 -z-10">
        <FieldBloom />
      </div>
      <TitleBar wordmark={!showOnboarding} notice={<OfflinePill />} power={usingMesh && !showOnboarding ? <PowerButton /> : null} onHome={() => navigate("/")} />

      <div className="relative flex min-h-0 flex-1">
        {/* Powering off (or any way to the mark screen): the whole app blurs out, then the mark comes in. Reduced motion cross-fades. */}
        <motion.div
          className="flex min-h-0 min-w-0 flex-1"
          initial={false}
          animate={showOnboarding ? { opacity: 0, filter: reduce ? "blur(0px)" : "blur(14px)" } : { opacity: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
          transition={reduce ? { duration: 0.2 } : { duration: 0.45, ease: EASE }}
        >
        <ChatSidebar />

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <ErrorBoundary key={location.pathname} label={location.pathname === "/" ? "Home" : location.pathname.slice(1)}>
            <motion.div key={location.pathname} style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0 }} {...RISE}>
              <Outlet />
            </motion.div>
          </ErrorBoundary>
        </div>
        </motion.div>

        <AnimatePresence>
          {showOnboarding ? (
            <Onboarding key="onboarding" boot={boot} />
          ) : null}
        </AnimatePresence>
      </div>
      <TakeoverModal />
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

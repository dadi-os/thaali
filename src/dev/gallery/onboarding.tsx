import { useEffect, useState } from "react";
import { publishLink, type LinkState } from "../../contexts/connection";
import { subscribeDesktopShell } from "../../contexts/desktopShell";
import { Onboarding } from "../../features/onboarding";
import { ForgetDeviceDialog } from "../../features/onboarding/ForgetDevice";
import { PowerButton } from "../../shared/layout/shell/PowerButton";
import { TitleBar } from "../../shared/layout/shell/TitleBar";
import { CASES } from "./cases";

/** `?link=checking|connecting|disconnected|failed|off|connected` puts the shared link store in a state; `?os=macos|windows|linux` picks the platform's title bar. */
function askedLink(): LinkState {
  const asked = new URLSearchParams(window.location.search).get("link");
  return asked === "failed" || asked === "off" || asked === "connected" || asked === "checking" || asked === "disconnected" ? asked : "connecting";
}

/** Onboarding over the title bar as AppShell stacks them, in the link state the URL asks for (connected shows the title bar's power button over the app instead), with the Forget this device confirmation AppShell hosts. */
function OnboardingFrame() {
  const link = askedLink();
  const [forgetOpen, setForgetOpen] = useState(false);
  useEffect(() => {
    publishLink(link);
  }, [link]);
  useEffect(
    () =>
      subscribeDesktopShell((action) => {
        if (action.type === "forget_device") {
          setForgetOpen(true);
        }
      }),
    [],
  );
  const connected = link === "connected";
  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden" style={{ background: "var(--field-bloom)" }}>
      <TitleBar wordmark={connected} notice={null} power={connected ? <PowerButton /> : null} onHome={() => undefined} />
      <div className="relative flex min-h-0 flex-1">{connected ? null : <Onboarding boot={{ status: "ready" }} />}</div>
      <ForgetDeviceDialog open={forgetOpen} onClose={() => setForgetOpen(false)} />
    </div>
  );
}

CASES["onboarding.frame"] = () => <OnboardingFrame />;

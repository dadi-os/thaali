import { useEffect, useState } from "react";
import { forgetDevice } from "../../contexts/connection";
import { subscribeDesktopShell } from "../../contexts/desktopShell";
import { pushToast } from "../../contexts/toasts";
import { AskTwiceButton } from "../../shared/ui/AskTwiceButton";

/**
 * Forget this device, asked in place: the first press (or Forget This Device… in the app menu) arms the button, the second takes
 * this computer off dadi and deletes its setup code, and onboarding then asks for a new one. A failure toasts its reason.
 */
export function ForgetDeviceButton({ arm = 0 }: { /** A request from the app menu that brought this page up: a new value arms it. */ arm?: number }) {
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (arm > 0) {
      setAsked((n) => n + 1);
    }
  }, [arm]);
  const [busy, setBusy] = useState(false);
  useEffect(() => subscribeDesktopShell((action) => action.type === "forget_device" && setAsked((n) => n + 1)), []);
  return (
    <AskTwiceButton
      icon="power"
      label="Forget this device"
      text="Forget this device"
      ask={busy ? "Forgetting…" : "Press again to forget"}
      asked={asked}
      disabled={busy}
      onConfirm={() => {
        setBusy(true);
        forgetDevice()
          .catch((failure: unknown) => pushToast({ key: "forget-device", tone: "error", title: "Couldn’t forget this device", body: failure instanceof Error ? failure.message : String(failure) }))
          .finally(() => setBusy(false));
      }}
    />
  );
}

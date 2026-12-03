import type { LinkState } from "../../contexts/connection";

/** The title bar's height: onboarding sits under it, so a mark centred on the window sits half of this above the area's centre. */
export const TITLE_BAR_PX = 40;

/** Launch's read of the saved setup code: still reading, or done. Reading it is retried quietly until it works. */
export type BootState = { status: "pending" } | { status: "ready" };

/** Where first run and the way back to dadi are. */
export type OnboardingStage =
  /** Reading the saved setup code at launch: the wordmark breathes. */
  | "starting"
  /** No setup code yet: the wordmark resolves alone before the paste card. */
  | "intro"
  | "paste"
  | "scan"
  /** Joining, with a new setup code or the saved one: the wordmark breathes. */
  | "connecting"
  /** Stopped (the tunnel is down, the last attempt ran out of time, or it was powered off): the mark at rest with a power button and Forget this device. */
  | "idle";

/** What decides the stage. */
export type OnboardingInputs = {
  boot: BootState;
  needsProvisioning: boolean;
  /** Which first-run view is up while no setup code is saved. */
  setupView: "intro" | "paste" | "scan";
  /** A join with a new setup code is in flight. */
  joining: boolean;
  /** The saved code's link to dadi. */
  link: LinkState;
};

/**
 * onboardingStage picks the screen: launch first, then first run (where a failed join goes back to the paste card, since only a
 * new code helps), then the saved code's link: breathing while an attempt runs, the power button once it has failed or was
 * powered off. There is no error card.
 */
export function onboardingStage(input: OnboardingInputs): OnboardingStage {
  if (input.boot.status === "pending") {
    return "starting";
  }
  if (input.needsProvisioning) {
    return input.joining ? "connecting" : input.setupView;
  }
  return input.link === "checking" || input.link === "connecting" ? "connecting" : "idle";
}

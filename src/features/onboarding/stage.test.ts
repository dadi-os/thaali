import { describe, expect, it } from "vitest";
import { onboardingStage, type OnboardingInputs } from "./stage";

const base: OnboardingInputs = {
  boot: { status: "ready" },
  needsProvisioning: false,
  setupView: "intro",
  joining: false,
};

describe("onboardingStage", () => {
  it("breathes while launch reads the setup code", () => {
    expect(onboardingStage({ ...base, boot: { status: "pending" }, needsProvisioning: true })).toBe("starting");
  });

  it("walks first run from the intro to the card and into connecting while a new code joins", () => {
    const first = { ...base, needsProvisioning: true };
    expect(onboardingStage(first)).toBe("intro");
    expect(onboardingStage({ ...first, setupView: "paste" })).toBe("paste");
    expect(onboardingStage({ ...first, setupView: "scan", joining: true })).toBe("connecting");
  });

  it("is always connecting when provisioned: no connect button and no failure screen", () => {
    expect(onboardingStage(base)).toBe("connecting");
  });
});

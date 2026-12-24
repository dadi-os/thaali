import { beforeEach, describe, expect, it, vi } from "vitest";
import { closePrompt, dismissPrompt, getPrompts, pressPrompt, resetPrompts, showPrompt } from "../../../contexts/prompts";
import { loginKey, loginPrompt, permissionPrompt } from "./notices";

const answers = () => ({ save: vi.fn(), later: vi.fn(), never: vi.fn() });

describe("page questions asked in place", () => {
  beforeEach(resetPrompts);

  it("offers to save a login with three answers, and waits out a full screen", () => {
    const a = answers();
    showPrompt(loginPrompt({ host: "okta.example", username: "me" }, "t1", a));
    const [prompt] = getPrompts();
    expect(prompt).toMatchObject({ title: "Save login to Chaavi?", body: "me on okta.example", heldInFullscreen: true });
    expect(prompt!.actions!.map((x) => x.label)).toEqual(["Save", "Not now", "Never for this site"]);
    pressPrompt(prompt!.id, 2);
    expect(a.never).toHaveBeenCalledOnce();
    expect(getPrompts()).toEqual([]);
  });

  it("counts running out of time as Not now, once", () => {
    const a = answers();
    showPrompt(loginPrompt({ host: "h", username: "" }, "t1", a));
    const { id } = getPrompts()[0]!;
    dismissPrompt(id);
    dismissPrompt(id);
    expect(a.later).toHaveBeenCalledOnce();
  });

  it("withdraws an offer the page took back without running it", () => {
    const a = answers();
    showPrompt(loginPrompt({ host: "h", username: "u" }, "t1", a));
    closePrompt(loginKey("t1"));
    expect(getPrompts()).toEqual([]);
    expect(a.later).not.toHaveBeenCalled();
  });

  it("asks a permission until it is answered, full screen or not", () => {
    const answer = vi.fn();
    showPrompt(permissionPrompt({ workspace: "w", origin: "https://meet.example", permission: "camera" }, "t1", { answer, dropped: vi.fn() }));
    const [prompt] = getPrompts();
    expect(prompt!.title).toBe("meet.example wants to use your camera");
    expect(prompt!.heldInFullscreen).toBeUndefined();
    expect(prompt!.visibleMs).toBeUndefined();
    pressPrompt(prompt!.id, 1);
    expect(answer).toHaveBeenCalledWith(false);
  });
});

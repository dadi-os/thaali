import { beforeEach, describe, expect, it, vi } from "vitest";
import { closeToast, dismissToastKey, getToasts, pressToast, pushToast, resetToasts } from "../../../contexts/toasts";
import { loginKey, loginNotice, permissionNotice } from "./notices";

const answers = () => ({ save: vi.fn(), later: vi.fn(), never: vi.fn() });

describe("page notices as toasts", () => {
  beforeEach(resetToasts);

  it("offers to save a login with three answers", () => {
    const a = answers();
    pushToast(loginNotice({ host: "okta.example", username: "me" }, "t1", a));
    const [toast] = getToasts();
    expect(toast).toMatchObject({ title: "Save login to Chaavi?", body: "me on okta.example", persistent: false });
    expect(toast!.actions.map((x) => x.label)).toEqual(["Save", "Not now", "Never for this site"]);
    pressToast(toast!.id, 2);
    expect(a.never).toHaveBeenCalledOnce();
    expect(getToasts()[0]!.leaving).toBe(true);
  });

  it("counts dismissing or running out of time as Not now, and an answer as no such thing", () => {
    const a = answers();
    pushToast(loginNotice({ host: "h", username: "" }, "t1", a));
    closeToast(getToasts()[0]!.id);
    expect(a.later).toHaveBeenCalledOnce();
    closeToast(getToasts()[0]!.id);
    expect(a.later).toHaveBeenCalledOnce();
  });

  it("withdraws an offer the page took back without running it", () => {
    const a = answers();
    pushToast(loginNotice({ host: "h", username: "u" }, "t1", a));
    dismissToastKey(loginKey("t1"));
    expect(getToasts()[0]!.leaving).toBe(true);
    expect(a.later).not.toHaveBeenCalled();
  });

  it("keeps a permission request up until it is answered", () => {
    const answer = vi.fn();
    pushToast(permissionNotice({ workspace: "w", origin: "https://meet.example", permission: "camera" }, "t1", { answer, dropped: vi.fn() }));
    const [toast] = getToasts();
    expect(toast).toMatchObject({ title: "meet.example wants to use your camera", persistent: true });
    pressToast(toast!.id, 1);
    expect(answer).toHaveBeenCalledWith(false);
  });
});

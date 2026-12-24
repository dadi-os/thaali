import { describe, expect, it } from "vitest";
import { createTerminalActivity, keyName } from "./activity";

describe("terminal activity summary", () => {
  it("says he typed nothing when nothing was recorded", () => {
    expect(createTerminalActivity().summary()).toBe("Ankur took over this terminal but typed nothing.");
  });

  it("lists the commands he ran, split at Enter, verbatim", () => {
    const activity = createTerminalActivity();
    activity.record({ type: "text", text: "ls -la" });
    activity.record({ type: "enter" });
    activity.record({ type: "text", text: "cd ~/src" });
    activity.record({ type: "enter" });
    expect(activity.summary()).toBe("Ankur took over this terminal and ran: `ls -la`, `cd ~/src`.");
  });

  it("applies Backspace to the line, drops a line at Ctrl-C and names keys in order", () => {
    const activity = createTerminalActivity();
    activity.record({ type: "text", text: "lss" });
    activity.record({ type: "backspace" });
    activity.record({ type: "enter" });
    activity.record({ type: "text", text: "sleep 100" });
    activity.record({ type: "key", name: "Ctrl-C" });
    activity.record({ type: "text", text: "pwd" });
    activity.record({ type: "enter" });
    expect(activity.summary()).toBe("Ankur took over this terminal and ran: `ls`, Ctrl-C, `pwd`.");
  });

  it("splits pasted text with newlines into commands and reports text left unrun", () => {
    const activity = createTerminalActivity();
    activity.record({ type: "text", text: "make\r\nmake test\npartial" });
    expect(activity.summary()).toBe("Ankur took over this terminal and ran: `make`, `make test`, then typed `partial` without running it.");
  });

  it("records an Enter on an empty line as the key", () => {
    const activity = createTerminalActivity();
    activity.record({ type: "key", name: "Up" });
    activity.record({ type: "enter" });
    expect(activity.summary()).toBe("Ankur took over this terminal and ran: Up, Enter.");
  });

  it("cuts a very long command and counts the commands past the list's end", () => {
    const activity = createTerminalActivity();
    activity.record({ type: "text", text: `echo ${"x".repeat(500)}` });
    activity.record({ type: "enter" });
    expect(activity.summary()).toContain(`\`echo ${"x".repeat(195)}…\``);
    for (let i = 0; i < 40; i += 1) {
      activity.record({ type: "text", text: `c${i}` });
      activity.record({ type: "enter" });
    }
    const summary = activity.summary();
    expect(summary).toContain("and 11 more");
    expect(summary).not.toContain("`c39`");
  });

  it("starts from nothing after a reset", () => {
    const activity = createTerminalActivity();
    activity.record({ type: "text", text: "ls" });
    activity.reset();
    expect(activity.summary()).toBe("Ankur took over this terminal but typed nothing.");
  });
});

describe("keyName", () => {
  it("names a key the way the summaries and the footer read it", () => {
    expect(keyName({ key: "c", ctrlKey: true, altKey: false, metaKey: false })).toBe("Ctrl-C");
    expect(keyName({ key: " ", ctrlKey: false, altKey: false, metaKey: false })).toBe("Space");
  });
});

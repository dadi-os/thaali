import { describe, expect, it } from "vitest";
import { createTerminalActivity } from "./activity";

describe("terminal activity summary", () => {
  it("says he typed nothing when nothing was recorded", () => {
    expect(createTerminalActivity().summary()).toBe("Ankur took over this terminal but typed nothing.");
  });

  it("lists the commands he ran, split at Enter, verbatim", () => {
    const activity = createTerminalActivity();
    activity.typed("ls -la\r");
    activity.typed("cd ~/src\r");
    expect(activity.summary()).toBe("Ankur took over this terminal and ran: `ls -la`, `cd ~/src`.");
  });

  it("applies Backspace to the line, drops a line at Ctrl-C and names keys in order", () => {
    const activity = createTerminalActivity();
    activity.typed("lss\x7f\r");
    activity.typed("sleep 100\x03");
    activity.typed("pwd\r");
    expect(activity.summary()).toBe("Ankur took over this terminal and ran: `ls`, Ctrl-C, `pwd`.");
  });

  it("splits pasted text with newlines into commands and reports text left unrun", () => {
    const activity = createTerminalActivity();
    activity.typed("make\r\nmake test\npartial");
    expect(activity.summary()).toBe("Ankur took over this terminal and ran: `make`, `make test`, then typed `partial` without running it.");
  });

  it("names history recall, records an empty Enter as the key and ignores cursor movement", () => {
    const activity = createTerminalActivity();
    activity.typed("\x1b[A\x1b[D\x1b[C\r");
    expect(activity.summary()).toBe("Ankur took over this terminal and ran: Up, Enter.");
  });

  it("cuts a very long command and counts the commands past the list's end", () => {
    const activity = createTerminalActivity();
    activity.typed(`echo ${"x".repeat(500)}\r`);
    expect(activity.summary()).toContain(`\`echo ${"x".repeat(195)}…\``);
    for (let i = 0; i < 40; i += 1) {
      activity.typed(`c${i}\r`);
    }
    const summary = activity.summary();
    expect(summary).toContain("and 11 more");
    expect(summary).not.toContain("`c39`");
  });

  it("starts from nothing after a reset", () => {
    const activity = createTerminalActivity();
    activity.typed("ls");
    activity.reset();
    expect(activity.summary()).toBe("Ankur took over this terminal but typed nothing.");
  });
});

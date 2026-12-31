import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelCommand, installPtyOpener, offerInput, type PtyLink, type PtyOpener } from "./link";

/** Every attachment opened, with what was typed into it and whether it was closed, in order. */
const opened: Array<{ tab: string; did: string[] }> = [];
const opener: PtyOpener = async (tab) => {
  const did: string[] = [];
  opened.push({ tab, did });
  return { input: (bytes) => void did.push(`input ${[...bytes].join(",")}`), resize: () => undefined, close: () => void did.push("close") } satisfies PtyLink;
};

afterEach(() => {
  opened.length = 0;
});

describe("cancelling what a shell is running", () => {
  it("types Control-C into the attachment of a terminal on show, and opens no other", async () => {
    installPtyOpener(opener);
    const typed = vi.fn(() => true);
    const withdraw = offerInput("t-shown", typed);
    await cancelCommand("t-shown");
    expect(typed).toHaveBeenCalledWith(new Uint8Array([3]));
    expect(opened).toEqual([]);
    withdraw();
  });

  it("attaches for the one key to a terminal that is not on show, and detaches", async () => {
    installPtyOpener(opener);
    await cancelCommand("t-away");
    expect(opened).toEqual([{ tab: "t-away", did: ["input 3", "close"] }]);
  });

  it("attaches itself when the terminal on show is not live and takes no input, and after it has withdrawn", async () => {
    installPtyOpener(opener);
    const withdraw = offerInput("t-shown", () => false);
    await cancelCommand("t-shown");
    withdraw();
    await cancelCommand("t-shown");
    expect(opened.map((one) => one.did)).toEqual([["input 3", "close"], ["input 3", "close"]]);
  });

  it("says so when the shell cannot be reached", async () => {
    installPtyOpener(() => Promise.reject(new Error("terminal_gone: the shell ended")));
    await expect(cancelCommand("t-gone")).rejects.toThrow("terminal_gone");
  });
});

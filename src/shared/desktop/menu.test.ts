import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CHORDS, MENU_ITEMS, UI_ACTION_IDS, UNDO_CHORD, appOwnsChord, chordOf } from "./menu";
import { PAGE_CHORDS } from "../../features/web/local/pageKeys";
import { updateLight } from "./shell";

const SRC = join(__dirname, "../..");
const menuRs = readFileSync(join(SRC, "../src-tauri/src/menu.rs"), "utf8");

function sources(dir = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sources(path);
    }
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && relative(SRC, path) !== "shared/desktop/menu.ts" ? [path] : [];
  });
}

describe("the menu table", () => {
  const code = sources().map((path) => readFileSync(path, "utf8")).join("\n");
  const ids = MENU_ITEMS.flatMap((def) => (def.id === undefined ? [] : [def.id]));

  it("gives every item a unique id", () => {
    expect(ids.filter((id, at) => ids.indexOf(id) !== at)).toEqual([]);
  });

  it("registers a handler in the page for every UI action", () => {
    expect(UI_ACTION_IDS.filter((id) => !code.includes(`"${id}"`))).toEqual([]);
  });

  it("runs every native item in Rust", () => {
    const natives = MENU_ITEMS.filter((def) => def.native === true && def.id !== "app.updateStatus").map((def) => def.id!);
    expect(natives.filter((id) => !menuRs.includes(`"${id}"`))).toEqual([]);
  });

  it("never gives two items the same accelerator on one platform", () => {
    for (const platform of ["macos", "other"] as const) {
      const accels = MENU_ITEMS.flatMap((def) => (def.accel === undefined ? [] : [typeof def.accel === "string" ? def.accel : def.accel[platform]])).map((a) => a.toLowerCase());
      expect(accels.filter((accel, at) => accels.indexOf(accel) !== at)).toEqual([]);
    }
  });

  it("spells chords the way the key matcher reads them", () => {
    expect(chordOf("CmdOrCtrl+Shift+T")).toBe("mod+shift+t");
    expect(chordOf("Ctrl+Tab")).toBe("ctrl+tab");
    expect(CHORDS.get("tab.new")).toBe("mod+t");
  });

  it("makes Undo the app's own item on Cmd+Z, not the engine's, and leaves a focused page to decide the chord", () => {
    expect(MENU_ITEMS.find((def) => def.id === "edit.undo")).toMatchObject({ text: "Undo", accel: "CmdOrCtrl+Z" });
    expect(MENU_ITEMS.filter((def) => def.predefined === "undo")).toEqual([]);
    expect(CHORDS.get("edit.undo")).toBe(UNDO_CHORD);
    expect(PAGE_CHORDS).not.toContain(UNDO_CHORD);
  });

  it("binds Copy Tab Address to the one chord, in the menu and in the chords a focused page hands back", () => {
    expect(CHORDS.get("tab.copyLink")).toBe("mod+shift+c");
    expect(PAGE_CHORDS).toContain("mod+shift+c");
    expect([...CHORDS].filter(([, chord]) => chord === "mod+shift+c")).toHaveLength(1);
  });

  it("gives W to the tab alone: Hide, Close with Shift and Delete with Alt, and Close Window no chord, so no press of it can close the window", () => {
    expect(CHORDS.get("tab.hide")).toBe("mod+w");
    expect(CHORDS.get("tab.close")).toBe("mod+shift+w");
    expect(CHORDS.get("tab.delete")).toBe("mod+alt+w");
    for (const chord of ["mod+w", "mod+shift+w", "mod+alt+w"]) {
      expect(PAGE_CHORDS).toContain(chord);
      expect([...CHORDS].filter(([, held]) => held === chord)).toHaveLength(1);
    }
    expect(MENU_ITEMS.find((def) => def.id === "window.close")).toMatchObject({ native: true });
    expect(MENU_ITEMS.find((def) => def.id === "window.close")?.accel).toBeUndefined();
    expect(MENU_ITEMS.filter((def) => def.predefined?.includes("close"))).toEqual([]);
    // Off a Mac `mod` is Ctrl: a terminal keeps Ctrl+W for its shell (delete a word) and hands over the chords with Shift and Alt.
    expect(appOwnsChord("mod+w", true, false)).toBe(false);
    expect(appOwnsChord("mod+shift+w", true, false)).toBe(true);
    expect(appOwnsChord("mod+alt+w", true, false)).toBe(true);
    expect(["mod+w", "mod+shift+w", "mod+alt+w"].map((chord) => appOwnsChord(chord, true, true))).toEqual([true, true, true]);
  });

  it("lists every browser chord of the menu among the chords a focused page hands back to the app", () => {
    const browserIds = [...CHORDS].filter(([id]) => id.startsWith("tab.") || id === "find.open").map(([, chord]) => chord);
    expect(browserIds.filter((chord) => !PAGE_CHORDS.includes(chord))).toEqual([]);
  });

  it("keeps the Rust page-chord list the same as the page's", () => {
    const rust = readFileSync(join(SRC, "../src-tauri/src/browser.rs"), "utf8");
    const listed = [...rust.slice(rust.indexOf("PAGE_CHORDS: [&str;")).split("];")[0]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!.split("\\\\").join("\\"));
    expect(listed).toEqual(PAGE_CHORDS);
  });
});

describe("update light", () => {
  it("lights for a download and a failure, and is dark for a check, its empty answer included", () => {
    const retry = () => undefined;
    expect(updateLight({ phase: "failed", reason: "timed out" }, retry)).toMatchObject({ tone: "error", detail: "timed out" });
    expect(updateLight({ phase: "downloading", version: "0.0.9", percent: null }, retry)).toMatchObject({ tone: "info", label: "Updating" });
    expect(updateLight({ phase: "up_to_date", version: "0.0.9" }, retry)).toBeNull();
    expect(updateLight({ phase: "checking" }, retry)).toBeNull();
  });
});

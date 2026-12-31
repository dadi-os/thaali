/**
 * Tests that mount UI keeping a width on this device read `localStorage`. Node 25+ ships its own `localStorage` global, which
 * hides happy-dom's and has no `getItem` without a backing file; where that happens a plain in-memory Storage takes its place.
 */
if (typeof window !== "undefined" && typeof globalThis.localStorage?.getItem !== "function") {
  const held = new Map<string, string>();
  const memory: Storage = {
    get length() {
      return held.size;
    },
    clear: () => held.clear(),
    getItem: (key) => held.get(key) ?? null,
    key: (index) => [...held.keys()][index] ?? null,
    removeItem: (key) => void held.delete(key),
    setItem: (key, value) => void held.set(key, String(value)),
  };
  Object.defineProperty(globalThis, "localStorage", { value: memory, configurable: true });
}

/**
 * happy-dom answers `getModifierState("AltGraph")` with `altKey`, so every Alt chord would read as AltGr, which the shortcut matcher takes for typing.
 * A browser reports AltGraph only for that key: here it is true only for an event made with `modifierAltGraph`.
 */
if (typeof KeyboardEvent !== "undefined") {
  const real = KeyboardEvent.prototype.getModifierState;
  KeyboardEvent.prototype.getModifierState = function (this: KeyboardEvent & { modifierAltGraph?: boolean }, key: string): boolean {
    return key === "AltGraph" ? this.modifierAltGraph === true : real.call(this, key);
  };
}

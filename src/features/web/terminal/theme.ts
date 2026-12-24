import type { ITerminalOptions, ITheme } from "@xterm/xterm";

/** A custom property of the document's root, read as it resolves now (so dark mode and the tab's ground follow the tokens). */
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** The screen's colours from the `--term-*` tokens. */
export function terminalTheme(): ITheme {
  return {
    background: token("--term-bg"),
    foreground: token("--term-fg"),
    cursor: token("--term-cursor"),
    cursorAccent: token("--term-bg"),
    selectionBackground: token("--term-selection"),
    black: token("--term-black"),
    red: token("--term-red"),
    green: token("--term-green"),
    yellow: token("--term-yellow"),
    blue: token("--term-blue"),
    magenta: token("--term-magenta"),
    cyan: token("--term-cyan"),
    white: token("--term-white"),
    brightBlack: token("--term-bright-black"),
    brightRed: token("--term-bright-red"),
    brightGreen: token("--term-bright-green"),
    brightYellow: token("--term-bright-yellow"),
    brightBlue: token("--term-bright-blue"),
    brightMagenta: token("--term-bright-magenta"),
    brightCyan: token("--term-bright-cyan"),
    brightWhite: token("--term-bright-white"),
  };
}

/** The type of the screen from the tokens: the bundled mono at its one weight (bold is carried by colour, not a faux weight), sized and spaced by `--term-size` and `--term-leading`. */
export function terminalType(): Pick<ITerminalOptions, "fontFamily" | "fontSize" | "lineHeight" | "fontWeight" | "fontWeightBold"> {
  return { fontFamily: token("--font-numeric"), fontSize: Number(token("--term-size")), lineHeight: Number(token("--term-leading")), fontWeight: "500", fontWeightBold: "500" };
}

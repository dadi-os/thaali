import type { ReactNode } from "react";
import { detectDesktopOs } from "../../desktop/os";
import { toggleMaximize } from "../../desktop/window";
import { WindowControls } from "./WindowControls";

export interface TitleBarProps {
  /** Show the centered દાદી; onboarding hides it while its own wordmark is on screen. */
  wordmark: boolean;
  /** What is wrong with dadi and the quiet note, drawn just right of the wordmark. */
  status: ReactNode;
  /** The power button: on the side opposite the window controls (right on macOS, left on Windows and Linux). */
  power?: ReactNode;
  /** Go home: the wordmark is the way back. */
  onHome: () => void;
}

/**
 * The desktop title bar: a 40 px glass strip that drags the window, with the દાદી wordmark
 * centered (it takes you home) and the status lights just right of it. The power button sits at the edge opposite the window controls. Windows and Linux
 * add their own window controls after it. macOS overlay titlebars already zoom on a native
 * double-click, so only the frameless bars toggle maximize here.
 */
export function TitleBar({ wordmark, status, power, onHome }: TitleBarProps) {
  const frameless = detectDesktopOs() !== "macos";

  return (
    <div className="titlebar" data-tauri-drag-region onDoubleClick={frameless ? () => void toggleMaximize() : undefined}>
      {wordmark ? (
        <button type="button" aria-label="Dadi home" onClick={onHome} className="flex h-full items-center px-4">
          <span aria-hidden="true" className="titlebar-mark">
            દાદી
          </span>
        </button>
      ) : null}
      <div className="absolute inset-y-1 left-[calc(50%+40px)] flex items-center">{status}</div>
      {frameless || !power ? null : <div className="absolute inset-y-1 right-3 flex items-center">{power}</div>}
      {frameless && power ? <div className="absolute inset-y-1 left-3 flex items-center">{power}</div> : null}
      {frameless ? <WindowControls /> : null}
    </div>
  );
}

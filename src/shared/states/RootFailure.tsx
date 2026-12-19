import { Component, type ReactNode } from "react";
import { logLine } from "../lib/log";
import { setMenuReady } from "../desktop/menu";

/**
 * The last boundary, around the whole app: when the shell itself throws, the page shows the recovery panel (index.html, outside React) and the
 * native menu's page items go dark. Check for Updates, Disconnect, Reload, Open Logs and Quit keep working because they run in Rust.
 */
export class RootFailure extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    logLine("error", `the app shell failed to render: ${error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)}`, "shell_render_failed");
    setMenuReady(false);
    window.__dadiRecovery?.show(error instanceof Error ? error.message : String(error));
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

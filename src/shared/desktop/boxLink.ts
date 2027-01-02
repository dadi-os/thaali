import { Channel, invoke } from "@tauri-apps/api/core";
import type { LinkClosed, LinkDial } from "../api/nas/link";

/** What `boxlink_open` rejects with when Nas answered instead of upgrading: `boxlink_refused:<status>:<body>`. */
const REFUSED = /^boxlink_refused:(\d+):([\s\S]*)$/;

/**
 * The desktop app's dial for the sync link: Rust opens the socket to `host` (`src-tauri/src/boxlink.rs`; Nas refuses a webview's `Origin`), answers Nas's pings itself and drops a link gone silent,
 * and relays every other frame here.
 */
export function nativeLinkDial(host: string): LinkDial {
  return (query, handlers) => {
    let session: number | null = null;
    let over = false;
    let closing: boolean | null = null;
    const end = (closed: LinkClosed) => {
      if (!over) {
        over = true;
        handlers.onClose(closed);
      }
    };
    const events = new Channel<{ type?: string; session?: number; code?: number; reason?: string }>((frame) => {
      if (frame.type === "link_open") {
        // The event names the session, and comes before `boxlink_open` resolves: what the link writes on opening must not wait for that.
        session = frame.session ?? null;
        handlers.onOpen();
      } else if (frame.type === "link_closed") {
        end({ code: frame.code ?? 0, reason: frame.reason ?? "" });
      } else if (!over) {
        handlers.onFrame(frame);
      }
    });
    const close = (bye: boolean) => void invoke("boxlink_close", { session, bye }).catch((error: unknown) => end({ code: 0, reason: String(error) }));
    invoke<number>("boxlink_open", { host, query, events }).then(
      (opened) => {
        session = opened;
        if (closing !== null) {
          close(closing);
        }
      },
      (error: unknown) => {
        const refused = REFUSED.exec(String(error));
        end(refused === null ? { code: 0, reason: String(error) } : { code: 0, reason: "refused", status: Number(refused[1]), body: refused[2] });
      },
    );
    return {
      send: (frames) => {
        if (session !== null && !over) {
          void invoke("boxlink_send", { session, frames }).catch((error: unknown) => end({ code: 0, reason: String(error) }));
        }
      },
      close: (bye = false) => {
        closing = bye;
        if (session !== null) {
          close(bye);
        }
      },
    };
  };
}

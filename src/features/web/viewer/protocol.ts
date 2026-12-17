/** Messages between the viewer and Nas about one tab, with the shapes and field names of the contract's data channels (`service/web/media.go`). */

/** The size the viewer shows a tab at. */
export type Viewport = { width: number; height: number; dpr: number };

/** Which button a pointer message is about. */
export type PointerButton = "none" | "left" | "middle" | "right";

/** `move` travels on the unreliable channel; `down`, `up` and `wheel` on the reliable one. `x` and `y` are fractions of the viewport, 0 to 1, on every pointer message. */
export type PointerMessage = {
  t: "move" | "down" | "up" | "wheel";
  seq: number;
  ts: number;
  x: number;
  y: number;
  button: PointerButton;
  buttons: number;
  click_count: number;
  delta_x: number;
  delta_y: number;
  modifiers: number;
};

/** A key going down or up; `text` is set only for a key that types a character. */
export type KeyMessage = { t: "key_down" | "key_up"; seq: number; ts: number; key: string; code: string; key_code: number; text: string; modifiers: number };

/** Text inserted whole: an input method's committed composition, or a paste. */
export type TextMessage = { t: "text"; seq: number; ts: number; text: string };

/** The uncommitted text of an input method, with the caret or selection inside it; empty text clears it. A commit follows as a `text` message. */
export type CompositionMessage = { t: "composition"; seq: number; ts: number; text: string; selection_start: number; selection_end: number };

/** The viewer's size changed. */
export type ViewportMessage = { t: "viewport"; seq: number; ts: number } & Viewport;

/** Anything the viewer sends to a tab. */
export type InputMessage = PointerMessage | KeyMessage | TextMessage | CompositionMessage | ViewportMessage;

/** What the viewer hands the pipe: a message without the `seq` and `ts` the pipe stamps. */
export type Unstamped<T extends InputMessage = InputMessage> = T extends InputMessage ? Omit<T, "seq" | "ts"> : never;

/** The frame just sent: `ack_seq` is the last input applied, the rest describes the page's scroll and size. */
export type FrameMeta = { t: "frame"; seq: number; ack_seq: number; scroll_x: number; scroll_y: number; scale: number; viewport: Viewport; server_ts: number };

/** What Nas tells the viewer beside the picture. `ack` is the chunked transport's: the answer to an input POST, which names the last input applied. */
export type MetaMessage = { t: "ready" } | FrameMeta | { t: "cursor"; cursor: string } | { t: "ack"; ack_seq: number };

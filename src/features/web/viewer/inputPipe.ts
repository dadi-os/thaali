import type { InputMessage, PointerMessage, Unstamped } from "./protocol";

/** What the pipe needs of its surroundings, so a test can run it on a fake clock and frame loop. */
export type InputPipeOptions = {
  /** Delivers one stamped message to the session. */
  send: (message: InputMessage) => void;
  /** The clock stamped on messages, in ms (`performance.now()`). */
  now: () => number;
  /** Runs `flush` at the next animation frame and returns a handle for `cancel`. */
  schedule: (flush: () => void) => number;
  cancel: (handle: number) => void;
  /** Told of each message as it is stamped, for the latency hook. */
  onStamp?: (message: InputMessage) => void;
};

/** The viewer's way into a session: pointer moves and wheel deltas coalesce to one message per animation frame; every other message goes at once, in order. */
export type InputPipe = {
  /** A pointer move or wheel: held until the next frame. Moves keep only the latest position; wheel deltas add up. */
  pointer(message: Unstamped<PointerMessage>): void;
  /** A button, key, text or composition message: held moves go first, then this one, now. Returns the `seq` it carries. */
  discrete(message: Unstamped): number;
  /** Sends what is held now. */
  flush(): void;
  /** Drops what is held and stops the frame callback. */
  dispose(): void;
};

/**
 * Creates the pipe. One `seq` counts every message across both kinds, so the server's `ack_seq` names exactly one input, and a held move is stamped when
 * it goes, with the latest position, so it never reaches the page after a click that came after it.
 */
export function createInputPipe({ send, now, schedule, cancel, onStamp }: InputPipeOptions): InputPipe {
  let seq = 0;
  let move: Unstamped<PointerMessage> | null = null;
  let wheel: Unstamped<PointerMessage> | null = null;
  let handle: number | null = null;

  const emit = (message: Unstamped): number => {
    seq += 1;
    const stamped = { ...message, seq, ts: now() } as InputMessage;
    onStamp?.(stamped);
    send(stamped);
    return seq;
  };

  const flush = (): void => {
    if (handle !== null) {
      cancel(handle);
      handle = null;
    }
    const held = [move, wheel];
    move = null;
    wheel = null;
    for (const message of held) {
      if (message !== null) {
        emit(message);
      }
    }
  };

  return {
    pointer(message) {
      if (message.t === "wheel") {
        wheel = wheel === null ? message : { ...message, delta_x: wheel.delta_x + message.delta_x, delta_y: wheel.delta_y + message.delta_y };
      } else {
        move = message;
      }
      handle ??= schedule(() => {
        handle = null;
        flush();
      });
    },
    discrete(message) {
      flush();
      return emit(message);
    },
    flush,
    dispose() {
      if (handle !== null) {
        cancel(handle);
      }
      handle = null;
      move = null;
      wheel = null;
    },
  };
}

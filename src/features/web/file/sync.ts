/** How many of the places this device wrote are remembered, to tell the box's echo of them from another device's move. */
export const SENT_KEPT = 8;

/** This install's id for the box's `by`, kept in the browser's storage so a reload is the same device. */
export function deviceId(): string {
  const held = localStorage.getItem(DEVICE_KEY);
  if (held !== null) {
    return held;
  }
  const made = `thaali-${crypto.randomUUID().slice(0, 8)}`;
  localStorage.setItem(DEVICE_KEY, made);
  return made;
}

const DEVICE_KEY = "thaali.device";

/** What a file tab knows of its own writes of the current place. */
export type Sync = {
  /** The places this device sent, newest last. */
  sent: readonly string[];
  /** A place was chosen here and is waiting for the quiet moment before it is sent. */
  pending: boolean;
};

export const idle: Sync = { sent: [], pending: false };

/** A place was chosen here and has not been sent yet. */
export function navigated(sync: Sync): Sync {
  return sync.pending ? sync : { ...sync, pending: true };
}

/** The place was sent. */
export function flushed(sync: Sync, link: string): Sync {
  return { sent: [...sync.sent.filter((held) => held !== link), link].slice(-SENT_KEPT), pending: false };
}

/**
 * Whether a current path that arrived from the box is another device's move to follow. It is not when it is the place on show, when `by` names this device or this device wrote it (the box's echo, which may arrive after the person has moved on:
 * an old echo must never pull the tab back), or while a newer place of this device waits to be sent (that one wins).
 */
export function follows(sync: Sync, shown: string, arrived: string, by?: string, device?: string): boolean {
  return arrived !== shown && (by === undefined || by !== device) && !sync.sent.includes(arrived) && !sync.pending;
}

/** Bytes of the header each message on the `video` data channel starts with. */
export const HEADER_BYTES = 18;

/** One complete picture off the `video` channel: an Annex B access unit with the stamp its header carried. */
export type AccessUnit = { seq: number; key: boolean; tsMs: number; data: Uint8Array };

/** What one message did: nothing yet, completed a picture, or showed that pictures were lost (so deltas cannot be decoded until the next keyframe). */
export type AssembleResult = { picture: AccessUnit | null; lost: boolean };

type Held = { seq: number; count: number; key: boolean; tsMs: number; parts: Map<number, Uint8Array> };

/**
 * Puts the `video` channel's messages back into pictures. Each message is `u8 version=1, u8 flags (bit 0 keyframe), u32 seq, u32 ts_ms, u16 index, u16 count, u32 len`, all big-endian,
 * then an Annex B fragment of `len` bytes; a picture over 60 KiB spans `count` messages. The channel is ordered but not reliable, so a picture with a missing
 * fragment, or a `seq` that skips, is lost: `lost` is reported once and every picture is dropped until a keyframe arrives, which the caller asks for.
 */
export function createAssembler() {
  let held: Held | null = null;
  let last = -1;
  let needKey = false;
  return {
    push(message: ArrayBuffer): AssembleResult {
      const view = new DataView(message);
      if (message.byteLength < HEADER_BYTES || view.getUint8(0) !== 1) {
        needKey = true;
        return { picture: null, lost: true };
      }
      const seq = view.getUint32(2);
      const index = view.getUint16(10);
      const count = view.getUint16(12);
      const length = view.getUint32(14);
      if (length !== message.byteLength - HEADER_BYTES || count === 0 || index >= count) {
        needKey = true;
        held = null;
        return { picture: null, lost: true };
      }
      let lost = false;
      if (held !== null && held.seq !== seq) {
        held = null;
        needKey = true;
        lost = true;
      }
      if (held === null) {
        if (last >= 0 && seq !== last + 1 && !needKey) {
          needKey = true;
          lost = true;
        }
        held = { seq, count, key: (view.getUint8(1) & 1) !== 0, tsMs: view.getUint32(6), parts: new Map() };
      }
      held.parts.set(index, new Uint8Array(message, HEADER_BYTES));
      if (held.parts.size < held.count) {
        return { picture: null, lost };
      }
      const done = held;
      held = null;
      last = done.seq;
      const data = new Uint8Array([...Array(done.count).keys()].reduce((sum, i) => sum + done.parts.get(i)!.length, 0));
      let at = 0;
      for (let i = 0; i < done.count; i++) {
        const part = done.parts.get(i)!;
        data.set(part, at);
        at += part.length;
      }
      if (needKey && !done.key) {
        return { picture: null, lost };
      }
      needKey = false;
      return { picture: { seq: done.seq, key: done.key, tsMs: done.tsMs, data }, lost };
    },
  };
}

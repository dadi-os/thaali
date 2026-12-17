import { describe, expect, it } from "vitest";
import { createAssembler, HEADER_BYTES } from "./accessUnits";

/** One `video` channel message: the contract's 18-byte header and `payload`. */
function message(seq: number, index: number, count: number, payload: number[], { key = false, tsMs = 40, version = 1, length = payload.length } = {}): ArrayBuffer {
  const buffer = new ArrayBuffer(HEADER_BYTES + payload.length);
  const view = new DataView(buffer);
  view.setUint8(0, version);
  view.setUint8(1, key ? 1 : 0);
  view.setUint32(2, seq);
  view.setUint32(6, tsMs);
  view.setUint16(10, index);
  view.setUint16(12, count);
  view.setUint32(14, length);
  new Uint8Array(buffer, HEADER_BYTES).set(payload);
  return buffer;
}

describe("access unit assembler", () => {
  it("returns a whole picture from one message with its stamp and key flag", () => {
    const result = createAssembler().push(message(1, 0, 1, [1, 2, 3], { key: true, tsMs: 123 }));
    expect(result.lost).toBe(false);
    expect(result.picture).toMatchObject({ seq: 1, key: true, tsMs: 123 });
    expect([...result.picture!.data]).toEqual([1, 2, 3]);
  });

  it("joins the fragments of a large picture in index order", () => {
    const assembler = createAssembler();
    expect(assembler.push(message(1, 1, 3, [4, 5], { key: true })).picture).toBeNull();
    expect(assembler.push(message(1, 0, 3, [1, 2, 3], { key: true })).picture).toBeNull();
    const done = assembler.push(message(1, 2, 3, [6], { key: true }));
    expect([...done.picture!.data]).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("reports a picture with a missing fragment as lost and waits for a keyframe", () => {
    const assembler = createAssembler();
    assembler.push(message(1, 0, 1, [1], { key: true }));
    expect(assembler.push(message(2, 0, 2, [2])).picture).toBeNull();
    const next = assembler.push(message(3, 0, 1, [3]));
    expect(next).toEqual({ picture: null, lost: true });
    expect(assembler.push(message(4, 0, 1, [4])).picture).toBeNull();
    const key = assembler.push(message(5, 0, 1, [5], { key: true }));
    expect(key.lost).toBe(false);
    expect(key.picture?.seq).toBe(5);
    expect(assembler.push(message(6, 0, 1, [6])).picture?.seq).toBe(6);
  });

  it("reports a skipped seq as lost once", () => {
    const assembler = createAssembler();
    assembler.push(message(1, 0, 1, [1], { key: true }));
    expect(assembler.push(message(3, 0, 1, [3]))).toEqual({ picture: null, lost: true });
    expect(assembler.push(message(4, 0, 1, [4]))).toEqual({ picture: null, lost: false });
  });

  it("treats a malformed message as lost", () => {
    const assembler = createAssembler();
    expect(assembler.push(message(1, 0, 1, [1], { version: 2 })).lost).toBe(true);
    expect(assembler.push(message(2, 0, 1, [1], { length: 9 })).lost).toBe(true);
    expect(assembler.push(new ArrayBuffer(4)).lost).toBe(true);
  });
});

/** One entry of an archive. */
export type ArchiveEntry = {
  /** The path inside the archive, with a trailing `/` for a folder. */
  path: string;
  /** Bytes once extracted, and, for zip, as stored. */
  size: number;
  packed: number | null;
  /** When it was last changed, or null when the archive has none. */
  modified: Date | null;
};

/** What reading an archive's listing found: its entries and the format's name. */
export type ArchiveListing = {
  format: "zip" | "tar" | "gzip";
  entries: ArchiveEntry[];
};

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;

function dosDate(date: number, time: number): Date | null {
  const year = ((date >> 9) & 0x7f) + 1980;
  const month = (date >> 5) & 0xf;
  const day = date & 0x1f;
  return month === 0 || day === 0
    ? null
    : new Date(
        year,
        month - 1,
        day,
        (time >> 11) & 0x1f,
        (time >> 5) & 0x3f,
        (time & 0x1f) * 2,
      );
}

/** The entries of a zip, read from its central directory without decompressing anything. Zip64 archives are refused with a message. */
export function listZip(bytes: Uint8Array): ArchiveEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (
    let i = bytes.length - 22;
    i >= Math.max(0, bytes.length - 22 - 0xffff);
    i--
  ) {
    if (view.getUint32(i, true) === EOCD) {
      end = i;
      break;
    }
  }
  if (end < 0) {
    throw new Error("this is not a zip archive (no end-of-archive record)");
  }
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  if (count === 0xffff || offset === 0xffffffff) {
    throw new Error(
      "this zip uses the Zip64 format, which the viewer does not list",
    );
  }
  const entries: ArchiveEntry[] = [];
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (
      offset + 46 > bytes.length ||
      view.getUint32(offset, true) !== CENTRAL
    ) {
      throw new Error("the zip's directory is damaged");
    }
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    entries.push({
      path: decoder.decode(
        bytes.subarray(offset + 46, offset + 46 + nameLength),
      ),
      size: view.getUint32(offset + 24, true),
      packed: view.getUint32(offset + 20, true),
      modified: dosDate(
        view.getUint16(offset + 14, true),
        view.getUint16(offset + 12, true),
      ),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function field(block: Uint8Array, from: number, length: number): string {
  const raw = block.subarray(from, from + length);
  const stop = raw.indexOf(0);
  return new TextDecoder().decode(stop < 0 ? raw : raw.subarray(0, stop));
}

/** Whether `bytes` start like a tar archive (the `ustar` marker of its first header). */
export function isTar(bytes: Uint8Array): boolean {
  return bytes.length >= 512 && field(bytes, 257, 5) === "ustar";
}

/** The entries of a tar, read from its headers without extracting anything. */
export function listTar(bytes: Uint8Array): ArchiveEntry[] {
  const entries: ArchiveEntry[] = [];
  let offset = 0;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      break;
    }
    const name = field(header, 0, 100);
    const prefix = field(header, 345, 155);
    const size = parseInt(field(header, 124, 12).trim() || "0", 8);
    const mtime = parseInt(field(header, 136, 12).trim() || "0", 8);
    const type = String.fromCharCode(header[156] ?? 0x30);
    const path =
      (prefix === "" ? name : `${prefix}/${name}`) +
      (type === "5" && !name.endsWith("/") ? "/" : "");
    if (Number.isNaN(size)) {
      throw new Error("the tar's headers are damaged");
    }
    entries.push({
      path,
      size,
      packed: null,
      modified: mtime > 0 ? new Date(mtime * 1000) : null,
    });
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

/** Lists a zip, a tar, or a gzip (which holds a tar, or one file). fflate gunzips the gzip kinds in memory; nothing is written to disk. */
export async function listArchive(
  bytes: Uint8Array,
  filename: string,
): Promise<ArchiveListing> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const { gunzipSync } = await import("fflate");
    const inner = gunzipSync(bytes);
    if (isTar(inner)) {
      return { format: "gzip", entries: listTar(inner) };
    }
    return {
      format: "gzip",
      entries: [
        {
          path: filename.replace(/\.gz$/i, ""),
          size: inner.length,
          packed: bytes.length,
          modified: null,
        },
      ],
    };
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return { format: "zip", entries: listZip(bytes) };
  }
  if (isTar(bytes)) {
    return { format: "tar", entries: listTar(bytes) };
  }
  throw new Error("this is not a zip, tar or gzip archive");
}

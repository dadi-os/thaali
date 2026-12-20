/** The last picture of each tab's page, kept so the slot can show the page on the frame the tab is chosen and a layer can stand in for the native view without asking the engine first. */
const pictures = new Map<string, string>();
/** Most pictures held at once: a picture is a full-size image, and this Mac has 8 GB. */
const MAX_PICTURES = 8;

/** The newest picture of `tab`'s page, or undefined for a tab not seen yet. */
export function snapshotOf(tab: string): string | undefined {
  return pictures.get(tab);
}

/** Keeps `picture` as the newest of `tab`; the picture least recently kept goes when too many are held. */
export function rememberSnapshot(tab: string, picture: string): void {
  pictures.delete(tab);
  pictures.set(tab, picture);
  while (pictures.size > MAX_PICTURES) {
    const oldest = pictures.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    pictures.delete(oldest);
  }
}

/** Forgets a tab's picture, for a tab that is gone. */
export function forgetSnapshot(tab: string): void {
  pictures.delete(tab);
}

/** How long a picture may be before the page is pictured again while it shows. */
export const REFRESH_MS = 2_000;

import { useEffect, useRef, type RefObject } from "react";
import { browserEngine } from "../../../shared/desktop/browser";
import { sendChipKey } from "../../../shared/desktop/overlay";
import { logLine } from "../../../shared/lib/log";
import type { NasWebFillItem } from "../../../types/nas";
import { chipItems } from "./ChipList";
import { localFillSource } from "./fillSource";
import { fieldOf, onChipKey } from "./store";
import { useOverlay } from "./useOverlay";

/** What the suggestion needs to know of its tab. `busy` is true while another surface (a menu, the Chaavi popover) is open over the page. */
export type FieldChipInput = {
  tab: string;
  region: RefObject<HTMLElement | null>;
  /** How far above its slot's drawing the page view sits, in px (the full-screen bar tucked under it); 0 when the page is in its slot. */
  lift?: number;
  host: string;
  field: ReturnType<typeof fieldOf>;
  busy: boolean;
};

/**
 * The inline suggestion for a focused sign-in field: this site's Chaavi logins, in a surface of its own beside the field. It opens when a username or
 * password field takes focus and the vault has a login for the site, and goes when the field loses focus, the page moves on, Escape is pressed
 * or a login is filled. Its keys come from the page (the field keeps focus); the page is told to hand them over only while the suggestion is up.
 */
export function useFieldChip({ tab, region, lift = 0, host, field, busy }: FieldChipInput): void {
  // One view serves every tab's suggestion: views are kept once made.
  const overlay = useOverlay("chip");
  const engine = browserEngine();
  /** The field the person put away with Escape or filled, so that it does not come back until focus leaves and returns. */
  const put = useRef<string | null>(null);
  const items = useRef<{ host: string; list: NasWebFillItem[] } | null>(null);
  const shown = useRef(false);
  const active = field !== undefined && field.field !== "otp" && !busy && host !== "";
  const key = active ? `${field.field}` : "";

  const tell = (count: number) => void engine.evaluate(tab, `window.__dadiFields&&(window.__dadiFields.open=${count})`).catch(() => undefined);
  const hide = () => {
    if (shown.current) {
      shown.current = false;
      tell(0);
    }
    void overlay.close().catch(() => undefined);
  };

  useEffect(() => {
    if (field === undefined) {
      put.current = null;
    }
  }, [field === undefined]);

  useEffect(
    () =>
      onChipKey((from, pressed) => {
        if (from !== tab || !shown.current) {
          return;
        }
        if (pressed === "esc") {
          put.current = key;
          hide();
        } else {
          void sendChipKey(pressed);
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, key],
  );

  useEffect(() => {
    if (!active || put.current === key) {
      hide();
      return undefined;
    }
    let current = true;
    const open = async () => {
      const cached = items.current;
      let list = cached !== null && cached.host === host ? cached.list : null;
      if (list === null) {
        const offer = await localFillSource(tab, () => host).offer({ type: "tab_field_focus", tab, form: "", field: "", rect: { x: 0, y: 0, width: 0, height: 0 }, gesture: false, kind: "login" });
        list = chipItems(offer.items);
        items.current = { host, list };
      }
      const box = region.current?.getBoundingClientRect();
      if (!current || box === undefined || list.length === 0) {
        if (current) {
          hide();
        }
        return;
      }
      const anchor = new DOMRect(box.left + field.x, box.top - lift + field.y, field.w, field.h);
      await overlay.open({ kind: "chip", items: list, host }, anchor, {
        fill: async (item) => {
          put.current = key;
          await localFillSource(tab, () => host).fill(`${tab}:${host}`, item);
        },
        dismiss: () => {
          put.current = key;
          hide();
        },
      });
      shown.current = true;
      tell(list.length);
    };
    open().catch((error) => {
      logLine("warn", `field suggestion: ${error instanceof Error ? error.message : String(error)}`);
      hide();
    });
    return () => {
      current = false;
    };
    // Reopen when the field moves or changes kind, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, field?.x, field?.y, field?.w, field?.h, host, busy, lift]);

  useEffect(() => hide, []);
}

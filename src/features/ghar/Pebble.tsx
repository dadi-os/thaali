import { AnimatePresence, motion } from "motion/react";
import type { CSSProperties } from "react";
import type { ActionList } from "../../shared/interaction/actions";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { SPRING } from "../../shared/motion";
import { Icon, type IconName } from "../../shared/ui/Icon";
import type { GharDevice, GharKind } from "../../types/ghar";
import { Slider, useDraft } from "./controls";
import { glowColor, has, isOn, isReachable, isSwitchable, num, pebbleLine } from "./model";

/**
 * The glyph each kind of device wears. Khisso's `GharLayout.symbol` is the same table in SF Symbols; the two change together.
 * A kind not listed wears {@link OTHER_GLYPH}.
 */
const KIND_GLYPH: Partial<Record<GharKind, IconName>> = {
  light: "bulb",
  plug: "plug",
  switch: "toggle",
  fan: "fan",
  air_purifier: "fan",
  thermostat: "thermometer",
  air_conditioner: "thermometer",
  heat_pump: "thermometer",
  temperature: "thermometer",
  lock: "lock",
  cover: "blinds",
  contact: "sensor",
  occupancy: "motion",
  humidity: "droplet",
  speaker: "speaker",
  tv: "tv",
  camera: "video",
  doorbell: "video",
  robot_vacuum: "vacuum",
};

/** The glyph of a kind with none of its own: four dots, as a thing among things. */
const OTHER_GLYPH: IconName = "circles";

/** The glyph a kind of device wears. */
export function kindGlyph(kind: GharKind): IconName {
  return KIND_GLYPH[kind] ?? OTHER_GLYPH;
}

/** How a device's pebble reads: lit, dark, or out of Ghar's reach. */
export function pebbleState(device: GharDevice): "on" | "off" | "unreachable" {
  return !isReachable(device) ? "unreachable" : isOn(device) ? "on" : "off";
}

/** The ring's stroke and the gap between it and the glass, in px, and the dash pattern of an unreachable device's ring. */
const RING = { stroke: 3, small: 2, large: 4, outset: 5, dashes: "3 4" } as const;

export type PebbleProps = {
  device: GharDevice;
  /** The glass circle's diameter in px: 72 to 128 in a tag's grid (the layout's pebble size), 32 on its head row. */
  size: number;
  /** The accessible name and tooltip: what a press does to which device. */
  label: string;
  disabled?: boolean;
  /** A command for the device is in flight. */
  busy?: boolean;
  onPress: () => void;
};

/**
 * One device as a glass pebble: its kind's glyph on a round glass face. On, the glass is tinted in the device's own light, more
 * the brighter it is, the glyph takes a deeper ink of that light and a ring outside the glass is its brightness; off, it is bare
 * glass with a quiet glyph; a device Ghar cannot reach has a dashed ring. The glyph settles in on a spring when the device
 * switches. Khisso's `LightPebble` is the same object.
 */
export function Pebble({ device, size, label, disabled = false, busy = false, onPress }: PebbleProps) {
  const state = pebbleState(device);
  const dims = has(device, "level");
  const strength = dims ? (num(device, "brightness") ?? 100) / 100 : 1;
  const stroke = size < 48 ? RING.small : size > 120 ? RING.large : RING.stroke;
  const box = size + RING.outset * 2;
  const radius = (box - stroke) / 2;
  const around = 2 * Math.PI * radius;
  const style = { width: size, height: size, "--light": state === "on" ? glowColor(device) : undefined, "--strength": state === "on" ? 0.3 + 0.4 * strength : 0 } as CSSProperties;
  return (
    <button type="button" className="ghar-pebble" data-state={state} aria-label={label} title={label} aria-pressed={isSwitchable(device) ? state === "on" : undefined} aria-busy={busy ? true : undefined} disabled={disabled} onClick={onPress} style={style}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={state === "on" ? "on" : "off"} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }} transition={SPRING} style={{ display: "flex" }}>
          <Icon name={kindGlyph(device.kind)} size={Math.max(15, Math.round(size * 0.38))} />
        </motion.span>
      </AnimatePresence>
      {state === "unreachable" || (state === "on" && dims) ? (
        <svg className="ghar-pebble__ring" viewBox={`0 0 ${box} ${box}`} strokeWidth={stroke} aria-hidden>
          {state === "unreachable" ? (
            <circle cx={box / 2} cy={box / 2} r={radius} strokeDasharray={RING.dashes} strokeWidth={2} />
          ) : (
            <>
              <circle data-part="track" cx={box / 2} cy={box / 2} r={radius} />
              <circle cx={box / 2} cy={box / 2} r={radius} strokeDasharray={around} strokeDashoffset={around * (1 - Math.max(0.02, strength))} />
            </>
          )}
        </svg>
      ) : null}
    </button>
  );
}

/** What a press on a device's pebble does, in words: switch it when it can be, else open it. */
export function pressLabel(device: GharDevice): string {
  return isSwitchable(device) && isReachable(device) ? `Switch ${isOn(device) ? "off" : "on"} ${device.name}` : `Open ${device.name}`;
}

export type DevicePebbleProps = {
  device: GharDevice;
  /** The pebble's diameter in px. */
  size: number;
  /** It is the one in the inspector. */
  selected?: boolean;
  /** A command for it is in flight. */
  busy?: boolean;
  /** Ghar is unreachable: the pebble shows its last reading and does not switch. */
  disabled?: boolean;
  onToggle: (on: boolean) => void;
  /** Set its brightness, 1 to 100. Given where the cell has room for the slider; it shows while a dimmable light is on. */
  onLevel?: (level: number) => void;
  /** Open the device in the inspector. */
  onSelect: () => void;
  /** What a right-click on it offers ({@link deviceActions}); absent where it has no menu. */
  actions?: () => ActionList;
};

/**
 * One device in a tag's grid: its pebble, its name and one short line ("62%", "Off", "Unreachable", a reading). A press on the
 * pebble switches the device (one that cannot be switched, or is out of reach, opens instead); the name opens it in the
 * inspector, and while it is the one there its cell has the selected wash; a right click opens its actions. Where the layout
 * gives the cell room, a lit dimmable light also has its own brightness slider.
 */
export function DevicePebble({ device, size, selected = false, busy = false, disabled = false, onToggle, onLevel, onSelect, actions }: DevicePebbleProps) {
  const [level, setLevel] = useDraft(num(device, "brightness") ?? 100);
  const context = useContextActions(() => (actions === undefined ? null : actions()));
  const reachable = isReachable(device);
  const switches = isSwitchable(device) && reachable;
  return (
    <div {...context} className="ghar-cell" data-unreachable={reachable ? undefined : ""} data-selected={selected ? "" : undefined}>
      <Pebble device={device} size={size} label={pressLabel(device)} busy={busy} disabled={switches && (disabled || busy)} onPress={() => (switches ? onToggle(!isOn(device)) : onSelect())} />
      <button type="button" aria-current={selected ? "true" : "false"} title={`Open ${device.name}`} onClick={onSelect} className="ghar-cell__name ui-trans ui-hover-fill">
        {device.name}
      </button>
      <span className="ghar-cell__line">{pebbleLine(device)}</span>
      {onLevel === undefined ? null : (
        <div className="ghar-cell__level">
          {switches && isOn(device) && has(device, "level") ? (
            <Slider value={level} color={glowColor(device)} thickness={4} name={`${device.name} brightness`} text={`${Math.round(level)}%`} disabled={disabled} onDrag={setLevel} onCommit={(fraction) => onLevel(Math.max(1, Math.round(fraction * 100)))} />
          ) : null}
        </div>
      )}
    </div>
  );
}

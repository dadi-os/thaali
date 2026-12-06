/**
 * How the Ghar page and the Home tile read the house: devices under their tags, what a device says
 * about itself, the commands the controls send, and the state Ghar holds once it accepts a command.
 */

import type { GharCapabilityName, GharCommand, GharDevice, GharTag } from "../../types/ghar";

/** The warm colour a light glows when it reports no colour of its own. */
const WARM = "#f0a868";

/** The coolest and warmest whites a light's colour temperature slider spans, in mireds. */
const COOL_MIREDS = 150;
const WARM_MIREDS = 500;

/** Heat setpoint steps the thermostat's stepper takes, in degrees. */
export const SETPOINT_STEP = 0.5;

/** One command for one device. */
export type DeviceCommand = { id: string; command: GharCommand };

/** A tag with the devices that carry it. A device with several tags is in several groups. */
export type TagGroup = { tag: GharTag; devices: GharDevice[] };

/** A one-tap colour for a light: its white (mireds) or its hue and saturation (each 0 to 254). */
export type Preset =
  | { name: string; swatch: string; mode: "color_temp"; mireds: number }
  | { name: string; swatch: string; mode: "hue_sat"; hue: number; saturation: number };

/** Whether the device has a capability. */
export function has(device: GharDevice, name: GharCapabilityName): boolean {
  return device.capabilities.some((cap) => cap.capability === name);
}

/** The colour modes a light's colour capability offers: `color_temp`, `hue_sat`. */
export function colorModes(device: GharDevice): string[] {
  const modes = device.capabilities.find((cap) => cap.capability === "color")?.config.modes;
  return Array.isArray(modes) ? modes.filter((mode): mode is string => typeof mode === "string") : [];
}

/** A number the device reports under `key`, or null. */
export function num(device: GharDevice, key: string): number | null {
  const value = device.state[key]?.value;
  return typeof value === "number" ? value : null;
}

export function isLight(device: GharDevice): boolean {
  return device.kind === "light";
}

/** True when the device reports whether it is on, so it has a switch. */
export function isSwitchable(device: GharDevice): boolean {
  return typeof device.state.on?.value === "boolean";
}

/** True unless Ghar reports the device gone: it is not online, or its bridge says it cannot reach it. */
export function isReachable(device: GharDevice): boolean {
  return device.online && device.state.reachable?.value !== false;
}

/** True when the device is reachable and Ghar last heard it on. */
export function isOn(device: GharDevice): boolean {
  return isReachable(device) && device.state.on?.value === true;
}

/** True for a light the house and tag controls can reach. */
export function isReachableLight(device: GharDevice): boolean {
  return isReachable(device) && isLight(device) && has(device, "on_off");
}

/** The colour of a light's dot and slider: grey when off, its hue when it shows one, warm white otherwise. */
export function lightColor(device: GharDevice): string {
  if (device.state.on?.value !== true) {
    return "var(--ink-ghost)";
  }
  if (device.state.color_mode?.value === "hue_sat") {
    return `hsl(${Math.round((Number(device.state.hue?.value ?? 0) / 254) * 360)} ${Math.round((Number(device.state.saturation?.value ?? 0) / 254) * 100)}% 58%)`;
  }
  return WARM;
}

/** The whites a light's glow is drawn from, by mireds: the swatches of the Candle, Warm white and Daylight presets. */
const WHITES = [
  { mireds: 454, rgb: [255, 180, 107] },
  { mireds: 370, rgb: [255, 226, 188] },
  { mireds: 154, rgb: [244, 247, 255] },
] as const;

/** The colour of a white at `mireds`, between the preset whites on either side of it. */
function whiteColor(mireds: number): string {
  const warmer = [...WHITES].reverse().find((white) => white.mireds >= mireds) ?? WHITES[0];
  const cooler = WHITES.find((white) => white.mireds <= mireds) ?? WHITES[WHITES.length - 1]!;
  const span = warmer.mireds - cooler.mireds;
  const t = span === 0 ? 0 : (warmer.mireds - mireds) / span;
  const [r, g, b] = warmer.rgb.map((channel, index) => Math.round(channel + (cooler.rgb[index]! - channel) * t));
  return `rgb(${r} ${g} ${b})`;
}

/**
 * The light a device gives, for its pebble: a light's own hue, or its white by colour temperature (warm white when it reports
 * neither); sage for anything else that is on. Khisso's `GharLayout.color` is the same rule.
 */
export function glowColor(device: GharDevice): string {
  if (!isLight(device)) {
    return "var(--sage)";
  }
  if (device.state.color_mode?.value === "hue_sat" && num(device, "hue") !== null) {
    return lightColor({ ...device, state: { ...device.state, on: { value: true, changed_at: "" } } });
  }
  return whiteColor(whiteMireds(device) ?? 370);
}

/** The one short line under a device's pebble: "62%" for a lit dimmable light, else what {@link stateLine} says. */
export function pebbleLine(device: GharDevice): string {
  return isOn(device) && has(device, "level") ? `${num(device, "brightness") ?? 100}%` : stateLine(device);
}

/** What a device is doing now, in a few words: "On · 62%", "Off", "60% open", "Unreachable". */
export function stateLine(device: GharDevice): string {
  const { state } = device;
  if (!isReachable(device)) {
    return "Unreachable";
  }
  if (isSwitchable(device)) {
    if (state.on?.value !== true) {
      return "Off";
    }
    return num(device, "brightness") !== null ? `On · ${num(device, "brightness")}%` : "On";
  }
  if (device.kind === "cover") {
    const open = num(device, "open_percent");
    return open === null ? "Reachable" : `${open}% open`;
  }
  if (device.kind === "thermostat") {
    const reading = num(device, "temperature");
    const heat = num(device, "heat_setpoint");
    return [reading === null ? null : `${reading}°`, heat === null ? null : `heat to ${heat}°`].filter((part) => part !== null).join(" · ") || "Reachable";
  }
  if (device.kind === "occupancy" && typeof state.occupancy?.value === "boolean") {
    return state.occupancy.value ? "Occupied" : "Not occupied";
  }
  return "Reachable";
}

/** "2800 K" for a white at `mireds`. */
export function kelvinLabel(mireds: number): string {
  return `${Math.round(1_000_000 / mireds)} K`;
}

/** Where a white sits on the colour temperature slider, 0 to 100: the warm end at 500 mireds, the cool end at 150. */
export function warmthPercent(mireds: number): number {
  return Math.max(0, Math.min(100, ((WARM_MIREDS - mireds) / (WARM_MIREDS - COOL_MIREDS)) * 100));
}

/** The mireds at a point 0 to 1 along the colour temperature slider. */
export function warmthMireds(fraction: number): number {
  return Math.round(WARM_MIREDS - fraction * (WARM_MIREDS - COOL_MIREDS));
}

/** A light's mireds when it shows a white, else null. */
export function whiteMireds(device: GharDevice): number | null {
  const mireds = num(device, "color_temp");
  return mireds !== null && mireds > 0 && device.state.color_mode?.value !== "hue_sat" ? mireds : null;
}

/** The one-tap colours under the sliders. */
export const PRESETS: readonly Preset[] = [
  { name: "Candle", swatch: "#ffb46b", mode: "color_temp", mireds: 454 },
  { name: "Warm white", swatch: "#ffe2bc", mode: "color_temp", mireds: 370 },
  { name: "Daylight", swatch: "#f4f7ff", mode: "color_temp", mireds: 154 },
  { name: "Peach", swatch: "#ffaa82", mode: "hue_sat", hue: 13, saturation: 124 },
  { name: "Sage", swatch: "#a9c79a", mode: "hue_sat", hue: 71, saturation: 90 },
];

/** The presets a light can show: whites need colour temperature, hues need hue and saturation. */
export function presetsFor(device: GharDevice): Preset[] {
  const modes = colorModes(device);
  return PRESETS.filter((preset) => modes.includes(preset.mode));
}

/** The preset a light is showing, within a step of its slider, or null. */
export function activePreset(device: GharDevice): string | null {
  const mireds = whiteMireds(device);
  const match = presetsFor(device).find((preset) =>
    preset.mode === "color_temp"
      ? mireds !== null && Math.abs(mireds - preset.mireds) <= 10
      : device.state.color_mode?.value === "hue_sat" &&
        Math.abs((num(device, "hue") ?? -99) - preset.hue) <= 4 &&
        Math.abs((num(device, "saturation") ?? -99) - preset.saturation) <= 12,
  );
  return match ? match.name : null;
}

/** The command that shows a preset. */
export function presetCommand(preset: Preset): GharCommand {
  return preset.mode === "color_temp" ? temperatureCommand(preset.mireds) : hueCommand(preset.hue, preset.saturation);
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

/** Every tag any device carries with the devices under it, by name. Ghar deletes a tag no device carries, so every tag listed has a device. */
export function tagGroups(devices: GharDevice[]): TagGroup[] {
  const groups = new Map<string, TagGroup>();
  for (const device of devices) {
    for (const tag of device.tags) {
      const group = groups.get(tag.name) ?? { tag, devices: [] };
      group.devices.push(device);
      groups.set(tag.name, group);
    }
  }
  return [...groups.values()].sort((a, b) => byName(a.tag.name, b.tag.name));
}

/** The devices that carry no tag. */
export function untaggedDevices(devices: GharDevice[]): GharDevice[] {
  return devices.filter((device) => device.tags.length === 0);
}

/** One card of the Home tile: the lights under a tag and how many are on. */
export type TagLights = { key: string; name: string; lights: GharDevice[]; on: number };

/** The lights under each tag they carry, a light under every one of its tags: tags with a light on first, the rest after in name order. */
export function tagLights(lights: GharDevice[]): TagLights[] {
  const tagged = tagGroups(lights).map((group): TagLights => ({ key: `tag:${group.tag.name}`, name: group.tag.name, lights: group.devices, on: group.devices.filter(isOn).length }));
  const rank = (card: TagLights) => (card.on > 0 ? 0 : 1);
  return tagged.map((card, index) => ({ card, index })).sort((a, b) => rank(a.card) - rank(b.card) || a.index - b.index).map((item) => item.card);
}

/** How many lights a set of devices holds and how many are on. */
export function countLights(devices: GharDevice[]): { lights: number; on: number } {
  const lights = devices.filter(isLight);
  return { lights: lights.length, on: lights.filter(isOn).length };
}

/** How a set of lights stands: every one on, some on, or none on. */
export type Power = "on" | "mixed" | "off";

/** A set of devices read as one thing: what the page says about a tag without opening it. */
export type GroupSummary = {
  /** How many devices the set holds. */
  devices: number;
  /** Its lights, and how many of them are reachable and on. */
  lights: number;
  on: number;
  /** How its lights stand; null when it holds no light, so it has no switch. */
  power: Power | null;
  /** Whether a brightness can be sent: it holds a reachable dimmable light. */
  dimmable: boolean;
  /** The mean brightness 0 to 100 of its lit dimmable lights, or 0 when none is lit. */
  level: number;
  /** How many of its devices Ghar cannot reach. */
  unreachable: number;
};

/** Reads a set of devices as one thing. */
export function summarize(devices: GharDevice[]): GroupSummary {
  const { lights, on } = countLights(devices);
  const levels = devices.filter((device) => isLight(device) && isOn(device) && has(device, "level")).map((device) => num(device, "brightness") ?? 100);
  return {
    devices: devices.length,
    lights,
    on,
    power: lights === 0 ? null : on === 0 ? "off" : on === lights ? "on" : "mixed",
    dimmable: devices.some((device) => isReachableLight(device) && has(device, "level")),
    level: levels.length > 0 ? Math.round(levels.reduce((sum, level) => sum + level, 0) / levels.length) : 0,
    unreachable: devices.filter((device) => !isReachable(device)).length,
  };
}

/** A set's partial state in words: "Off", "3 of 5 on", "All 5 on", "On" for a lone light, or its device count when it holds no light. */
export function groupLine(summary: GroupSummary): string {
  if (summary.power === null) {
    return `${summary.devices} ${summary.devices === 1 ? "device" : "devices"}`;
  }
  if (summary.power === "off") {
    return "Off";
  }
  if (summary.power === "on") {
    return summary.lights === 1 ? "On" : `All ${summary.lights} on`;
  }
  return `${summary.on} of ${summary.lights} on`;
}

/** One row of the page: a tag with its devices, or the devices that carry no tag (`tag` null). */
export type HouseGroup = { key: string; tag: GharTag | null; name: string; devices: GharDevice[] };

/** The name the group of devices with no tag goes by. */
export const UNTAGGED = "Untagged";

/**
 * The house as the page lists it: every tag with its devices, the tag with the most devices first and then by name (an order that
 * does not move while lights switch, and puts a tag that holds others above them), and last the devices with no tag, when there are any.
 */
export function houseGroups(devices: GharDevice[]): HouseGroup[] {
  const tagged = tagGroups(devices)
    .map((group): HouseGroup => ({ key: `tag:${group.tag.id}`, tag: group.tag, name: group.tag.name, devices: group.devices }))
    .sort((a, b) => b.devices.length - a.devices.length || byName(a.name, b.name));
  const bare = untaggedDevices(devices);
  return bare.length === 0 ? tagged : [...tagged, { key: "untagged", tag: null, name: UNTAGGED, devices: bare }];
}

/**
 * Where the lit lights are, as the narrowest tags that together hold every one of them: tags are walked smallest first and a tag is
 * named only when it holds a lit light no named tag already covers, so "all lights" is not named when the rooms explain it.
 * @returns the tag names, or null when a lit light carries no tag (the tags would not say where everything lit is)
 */
export function whereOn(devices: GharDevice[]): string[] | null {
  const lit = devices.filter((device) => isLight(device) && isOn(device));
  if (lit.some((device) => device.tags.length === 0)) {
    return null;
  }
  const covered = new Set<string>();
  const places: string[] = [];
  const narrowestFirst = tagGroups(devices).sort((a, b) => a.devices.length - b.devices.length || byName(a.tag.name, b.tag.name));
  for (const group of narrowestFirst) {
    const fresh = group.devices.filter((device) => isLight(device) && isOn(device) && !covered.has(device.id));
    if (fresh.length > 0) {
      places.push(group.tag.name);
      for (const device of group.devices) {
        covered.add(device.id);
      }
    }
  }
  return places;
}

/** The most places the summary names before it only counts. */
const PLACES_NAMED = 3;

/** "a", "a and b", "a, b and c". */
function listed(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The house in one line: "3 lights on: kitchen lights and living room lights · 1 unreachable". */
export function houseLine(devices: GharDevice[]): string {
  const { lights, on, unreachable } = summarize(devices);
  const places = on > 0 ? whereOn(devices) : null;
  const where = places !== null && places.length > 0 && places.length <= PLACES_NAMED ? `: ${listed(places)}` : "";
  const state = lights === 0 ? `${devices.length} ${devices.length === 1 ? "device" : "devices"}` : on === 0 ? "All lights are off" : `${on} ${on === 1 ? "light" : "lights"} on${where}`;
  return unreachable > 0 ? `${state} · ${unreachable} unreachable` : state;
}

export function switchCommand(on: boolean): GharCommand {
  return { capability: "on_off", command: on ? "on" : "off" };
}

export function levelCommand(level: number): GharCommand {
  return { capability: "level", command: "move_to", params: { level } };
}

export function temperatureCommand(mireds: number): GharCommand {
  return { capability: "color", command: "temperature", params: { mireds } };
}

export function hueCommand(hue: number, saturation: number): GharCommand {
  return { capability: "color", command: "hue_saturation", params: { hue, saturation } };
}

/** Open, stop or close a cover. */
export function coverCommand(command: "open" | "stop" | "close"): GharCommand {
  return { capability: "cover", command };
}

/** Move a cover to `percent` open. */
export function liftCommand(percent: number): GharCommand {
  return { capability: "cover", command: "go_to_lift", params: { percent_open: percent } };
}

/** Set a thermostat's heat setpoint to `celsius`. */
export function setpointCommand(celsius: number): GharCommand {
  return { capability: "thermostat", command: "set_setpoint", params: { heat_c: celsius } };
}

/** Switch every reachable light: all off when any is on, else all on. */
export function sectionSwitch(devices: GharDevice[]): DeviceCommand[] {
  const lights = devices.filter(isReachableLight);
  const anyOn = lights.some(isOn);
  return lights.filter((device) => isOn(device) === anyOn).map((device) => ({ id: device.id, command: switchCommand(!anyOn) }));
}

/** Every reachable light that is on, off. */
export function allOff(devices: GharDevice[]): DeviceCommand[] {
  return devices.filter((device) => isReachableLight(device) && isOn(device)).map((device) => ({ id: device.id, command: switchCommand(false) }));
}

/** Every reachable dimmable light to `level`, which turns it on. */
export function sectionLevelCommands(devices: GharDevice[], level: number): DeviceCommand[] {
  return devices.filter((device) => isReachableLight(device) && has(device, "level")).map((device) => ({ id: device.id, command: levelCommand(level) }));
}

/** The device as Ghar holds it once it has accepted `command`, so the page does not wait on the refetch. */
export function applyCommand(device: GharDevice, command: GharCommand): GharDevice {
  const at = new Date().toISOString();
  const set = (values: Record<string, unknown>): GharDevice => ({
    ...device,
    state: {
      ...device.state,
      ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, changed_at: at }])),
    },
  });
  const params = command.params ?? {};
  if (command.capability === "on_off" && command.command !== "toggle") {
    return set({ on: command.command === "on" });
  }
  if (command.capability === "level" && command.command === "move_to") {
    return set(isLight(device) || device.kind === "plug" ? { brightness: params.level, on: true } : { brightness: params.level });
  }
  if (command.capability === "color" && command.command === "temperature") {
    return set({ color_temp: params.mireds, color_mode: "color_temp" });
  }
  if (command.capability === "color" && command.command === "hue_saturation") {
    return set({ hue: params.hue, saturation: params.saturation, color_mode: "hue_sat" });
  }
  if (command.capability === "cover" && command.command === "go_to_lift") {
    return set({ open_percent: params.percent_open });
  }
  if (command.capability === "cover" && command.command === "open") {
    return set({ open_percent: 100 });
  }
  if (command.capability === "cover" && command.command === "close") {
    return set({ open_percent: 0 });
  }
  if (command.capability === "thermostat" && command.command === "set_setpoint" && params.heat_c !== undefined) {
    return set({ heat_setpoint: params.heat_c });
  }
  return device;
}

/** How the page lays the house out: every group open on its devices at one pebble size, or a list of closed rows that open. */
export type HouseLayout = { mode: "open"; columns: number; pebble: number } | { mode: "list" };

/** The pebble diameters an open layout tries, largest first, in px. */
export const PEBBLE_SIZES = [176, 128, 96, 72] as const;

/** From this pebble size up a cell has room for its light's own brightness slider under its name. */
export const ROOMY_PEBBLE = 128;

/** The page's measures the layout is worked out from, in px; `ghar.css` draws to the same numbers. */
const MEASURE = {
  /** Between cards. */
  gap: 10,
  /** A closed row in the list. */
  row: 60,
  /** An open card's head, and the brightness row under it when the group has a dimmable light. */
  head: 64,
  level: 36,
  /** An open card's padding around its pebbles: both sides, and top plus bottom. */
  padX: 28,
  padY: 22,
  /** A pebble's cell is this much wider than the pebble and this much taller (its name and line). */
  cellX: 32,
  cellY: 72,
  /** A roomy cell's brightness slider. */
  cellLevel: 28,
  /** Between pebble cells: columns, rows. */
  cellGapX: 8,
  cellGapY: 8,
  /** The narrowest an open card gets, whatever its pebbles. */
  card: 300,
} as const;

/** The list is chosen over an open layout that would scroll only when its rows fill at least this share of the height. */
const LIST_FILLS = 0.85;

/** An open card's narrowest width at a pebble size: two cells, or the head's own minimum. */
function cardMin(pebble: number): number {
  return Math.max(MEASURE.card, 2 * (pebble + MEASURE.cellX) + MEASURE.cellGapX + MEASURE.padX);
}

/** The height of the open layout: cards `columns` to a row, each row as tall as its tallest card. */
function openHeight(groups: HouseGroup[], width: number, columns: number, pebble: number): number {
  const cell = pebble + MEASURE.cellX;
  const cellHeight = pebble + MEASURE.cellY + (pebble >= ROOMY_PEBBLE ? MEASURE.cellLevel : 0);
  let total = 0;
  for (let start = 0; start < groups.length; start += columns) {
    const row = groups.slice(start, start + columns);
    const card = (width - MEASURE.gap * (row.length - 1)) / row.length;
    const across = Math.max(1, Math.floor((card - MEASURE.padX + MEASURE.cellGapX) / (cell + MEASURE.cellGapX)));
    const tallest = Math.max(
      ...row.map((group) => {
        const cells = group.devices.length + (group.tag === null ? 0 : 1);
        const rows = Math.ceil(cells / across);
        return MEASURE.head + (summarize(group.devices).dimmable ? MEASURE.level : 0) + MEASURE.padY + rows * cellHeight + (rows - 1) * MEASURE.cellGapY;
      }),
    );
    total += tallest + (start === 0 ? 0 : MEASURE.gap);
  }
  return total;
}

/**
 * The layout that fills the page best: every group open on its devices with the largest pebbles that fit without scrolling,
 * in the column count that leaves the last row least ragged; when even the smallest does not fit, the list of closed rows if the
 * rows alone fill most of the height, else the open layout at the smallest pebble, which scrolls. A house of few tags is its devices;
 * a house of many is its tags.
 * @param width the list's width in px; not yet measured (0) is the list
 * @param height the list's height in px
 */
export function houseLayout(groups: HouseGroup[], width: number, height: number): HouseLayout {
  if (groups.length === 0 || width <= 0 || height <= 0) {
    return { mode: "list" };
  }
  const most = (pebble: number) => Math.max(1, Math.min(groups.length, Math.floor((width + MEASURE.gap) / (cardMin(pebble) + MEASURE.gap))));
  for (const pebble of PEBBLE_SIZES) {
    const fitting = Array.from({ length: most(pebble) }, (_, index) => index + 1).filter((columns) => openHeight(groups, width, columns, pebble) <= height);
    if (fitting.length > 0) {
      const ragged = (columns: number) => (columns - (groups.length % columns)) % columns;
      const columns = fitting.reduce((best, next) => (ragged(next) < ragged(best) || (ragged(next) === ragged(best) && next > best) ? next : best));
      return { mode: "open", columns, pebble };
    }
  }
  const list = groups.length * (MEASURE.row + MEASURE.gap) - MEASURE.gap;
  const smallest = PEBBLE_SIZES[PEBBLE_SIZES.length - 1]!;
  return list >= height * LIST_FILLS ? { mode: "list" } : { mode: "open", columns: most(smallest), pebble: smallest };
}

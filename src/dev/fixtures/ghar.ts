import type { GharAttributeState, GharDevice, GharTag } from "../../types/ghar";
import type { Scenario } from "../scenario";
import { ago, HOUR, MIN } from "./time";

/** The id a fixture tag has. */
function tag(index: number, name: string): GharTag {
  return { id: `t0000000-0000-4000-8000-${index.toString().padStart(12, "0")}`, name };
}

const ALL_LIGHTS = tag(1, "all lights");
const ROOM_LIGHTS = tag(2, "ankur's room lights");
const BED_LIGHTS = tag(3, "ankur's bed lights");
const READING = tag(4, "reading");
const LIVING = tag(5, "living room lights");
const KITCHEN = tag(6, "kitchen lights");
const CLIMATE = tag(7, "climate");

function state(entries: Record<string, unknown>, minutes: number): Record<string, GharAttributeState> {
  return Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, { value, changed_at: ago(minutes * MIN) }]));
}

function device(index: number, partial: Pick<GharDevice, "name" | "kind" | "capabilities" | "state"> & { online?: boolean; tags?: GharTag[]; bridge?: string }): GharDevice {
  return {
    id: `d0000000-0000-4000-8000-${index.toString().padStart(12, "0")}`,
    name: partial.name,
    kind: partial.kind,
    product_name: "Smart RGBTW Bulb",
    bridge_name: partial.bridge ?? null,
    tags: partial.tags ?? [],
    capabilities: partial.capabilities,
    online: partial.online ?? true,
    last_seen_at: ago(5 * MIN),
    state: partial.state,
  };
}

const LIGHT_CAPS: GharDevice["capabilities"] = [
  { capability: "on_off", config: {} },
  { capability: "level", config: { max: 100, min: 0 } },
  { capability: "color", config: { modes: ["hue_sat", "color_temp"] } },
];

/** The rooms of the houses that have only so many tags, each with its lights; a house of N tags is the first N. */
const ROOMS: ReadonlyArray<readonly [room: string, lights: readonly string[]]> = [
  ["bedroom", ["Desk Lamp", "Bedside Lamp", "Ceiling Light"]],
  ["living room", ["Floor Lamp", "Sofa Lamp", "Shelf Light", "TV Backlight"]],
  ["kitchen", ["Counter Lights", "Pendant"]],
  ["hallway", ["Hall Light"]],
  ["bathroom", ["Mirror Light", "Shower Light"]],
  ["porch", ["Porch Light", "Path Lights", "Door Light"]],
  ["office", ["Monitor Bar", "Task Lamp"]],
  ["dining", ["Table Pendant", "Sideboard Lamp"]],
  ["garage", ["Garage Light"]],
  ["guest room", ["Guest Lamp", "Guest Ceiling"]],
  ["stairs", ["Stair Light"]],
  ["garden", ["Tree Lights", "Deck Lights", "Shed Light"]],
];

/** A house of `count` tags that share no device: each room's lights, some on at different whites and one a colour, one out of reach. */
function rooms(count: number): GharDevice[] {
  let index = 0;
  return ROOMS.slice(0, count).flatMap(([room, lights], roomIndex) =>
    lights.map((name) => {
      index += 1;
      const on = index % 3 !== 0;
      const colour = index % 4 === 2;
      return device(100 + index, {
        name,
        kind: "light",
        tags: [tag(20 + roomIndex, room)],
        capabilities: LIGHT_CAPS,
        bridge: name === "Ceiling Light" ? "Hue Bridge" : undefined,
        state: state({ on, brightness: 30 + ((index * 17) % 70), ...(colour ? { hue: 150 + index * 9, saturation: 170, color_mode: "hue_sat" } : { color_temp: 250 + ((index * 37) % 200), color_mode: "color_temp" }), ...(name === "Ceiling Light" ? { reachable: false } : {}) }, 10 * index),
      });
    }),
  );
}

/** How many tags each few-tags scenario's house has. */
const ROOM_COUNT: Partial<Record<Scenario, number>> = { "ghar-1": 1, "ghar-2": 2, "ghar-3": 3, "ghar-6": 6, "ghar-12": 12 };

/** Ghar `GET /devices`. */
export function devices(scenario: Scenario): GharDevice[] {
  if (scenario === "empty") {
    return [];
  }
  const count = ROOM_COUNT[scenario];
  if (count !== undefined) {
    return rooms(count);
  }
  const long = scenario === "long";
  const base = [
    device(1, { name: "Desk Lamp", kind: "light", tags: [ALL_LIGHTS, ROOM_LIGHTS, READING], capabilities: LIGHT_CAPS, state: state({ on: true, brightness: 100, color_temp: 356, hue: 19, saturation: 159, color_mode: "color_temp" }, 90) }),
    device(2, { name: long ? "Bedside lamp with the very long name that the user gave it years ago" : "Bedside Lamp", kind: "light", tags: [ALL_LIGHTS, ROOM_LIGHTS, BED_LIGHTS, READING], capabilities: LIGHT_CAPS, state: state({ on: false, brightness: 40, color_temp: 400, color_mode: "color_temp" }, 200) }),
    device(3, { name: "Floor Lamp", kind: "light", tags: [ALL_LIGHTS, LIVING, READING], capabilities: LIGHT_CAPS, state: state({ on: true, brightness: 62, hue: 210, saturation: 180, color_mode: "hue_sat" }, 12) }),
    device(4, { name: "Ceiling Light", kind: "light", bridge: "Hue Bridge", tags: [ALL_LIGHTS, ROOM_LIGHTS], capabilities: LIGHT_CAPS, state: state({ on: true, brightness: 80, reachable: false }, 600) }),
    device(5, { name: "Counter Lights", kind: "light", tags: [ALL_LIGHTS, KITCHEN], capabilities: LIGHT_CAPS, state: state({ on: true, brightness: 30, color_temp: 300, color_mode: "color_temp" }, 30) }),
    device(6, { name: "Window Blind", kind: "cover", tags: [CLIMATE], capabilities: [{ capability: "cover", config: {} }], state: state({ open_percent: 60 }, 120) }),
    device(7, { name: "Thermostat", kind: "thermostat", tags: [CLIMATE], capabilities: [{ capability: "thermostat", config: {} }], state: state({ temperature: 21.5, heat_setpoint: 21 }, 4) }),
    device(8, { name: "Hallway Sensor", kind: "occupancy", capabilities: [{ capability: "sensor", config: { measurements: ["occupancy"] } }], state: state({ occupancy: false }, 8 * HOUR / MIN) }),
    device(9, { name: long ? "Garage light that nobody has put under a tag since it was paired" : "Garage Light", kind: "light", capabilities: LIGHT_CAPS, state: state({ on: false, brightness: 70, color_temp: 370, color_mode: "color_temp" }, 300) }),
  ];
  if (scenario !== "many") {
    return base;
  }
  const shelves = Array.from({ length: 7 }, (_, index) =>
    device(10 + index, { name: `Shelf Light ${index + 1}`, kind: "light", tags: [ALL_LIGHTS, LIVING], capabilities: LIGHT_CAPS, state: state({ on: index % 2 === 0, brightness: 40 + index * 8, color_temp: 330, color_mode: "color_temp" }, 20 + index) }),
  );
  return [...base, ...shelves];
}

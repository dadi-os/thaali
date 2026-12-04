import { Inspector } from "../../features/ghar/Inspector";
import { houseGroups, type HouseGroup } from "../../features/ghar/model";
import { tagActions } from "../../features/ghar/tagActions";
import { TagDevicesDialog } from "../../features/ghar/TagDevicesDialog";
import { DevicePebble } from "../../features/ghar/Pebble";
import { TagGroup } from "../../features/ghar/TagGroup";
import type { GharDevice } from "../../types/ghar";
import { devices } from "../fixtures/ghar";
import { CASES } from "./cases";

/** Ghar's parts in the states a page cannot be put in by a URL: a command in flight, Ghar unreachable with its last reading on screen, every kind's glyph off and on, each partial state of a tag, a tag in a narrow column, and the tag dialog refused. */

const noop = () => undefined;
const house = devices("normal");
const groups = houseGroups(house);
const named = (name: string) => groups.find((group) => group.name === name)!;
const desk = house.find((device) => device.name === "Desk Lamp")!;
const ceiling = house.find((device) => device.name === "Ceiling Light")!;
const kettle: GharDevice = { ...desk, id: "kettle", name: "Kettle", kind: "plug", capabilities: [{ capability: "on_off", config: {} }], state: { on: desk.state.on! }, tags: [] };
const withPower = (group: HouseGroup, on: boolean): HouseGroup => ({ ...group, devices: group.devices.map((device) => ({ ...device, state: { ...device.state, on: { value: on, changed_at: device.state.on?.changed_at ?? "" }, reachable: { value: true, changed_at: "" } } })) });

/** A device's pebble as a tag's grid draws it, alone. */
function Cell({ device, selected = false, busy = false, disabled = false }: { device: GharDevice; selected?: boolean; busy?: boolean; disabled?: boolean }) {
  return (
    <div style={{ width: 120 }}>
      <DevicePebble device={device} selected={selected} busy={busy} disabled={disabled} onToggle={noop} onSelect={noop} />
    </div>
  );
}

/** Every kind of device Ghar names, each as its pebble: the glyph table, off and on. */
function Glyphs() {
  const kinds: GharDevice["kind"][] = ["light", "plug", "switch", "fan", "air_purifier", "thermostat", "air_conditioner", "heat_pump", "temperature", "lock", "cover", "contact", "occupancy", "humidity", "speaker", "tv", "camera", "doorbell", "robot_vacuum", "other"];
  const of = (kind: GharDevice["kind"], on: boolean): GharDevice => ({ ...kettle, id: `${kind}-${on}`, name: kind.replace(/_/g, " "), kind, state: { on: { value: on, changed_at: "" } } });
  return (
    <div className="ghar-grid" style={{ width: 860, borderTop: 0 }}>
      {[false, true].flatMap((on) => kinds.map((kind) => <DevicePebble key={`${kind}-${on}`} device={of(kind, on)} onToggle={noop} onSelect={noop} />))}
    </div>
  );
}

/** A tag's card as the Ghar page draws it. */
function Group({ group, open = false, renaming = false, disabled = false, width = 720 }: { group: HouseGroup; open?: boolean; renaming?: boolean; disabled?: boolean; width?: number }) {
  return (
    <div className="ghar-list" style={{ width }}>
      <TagGroup
        group={group}
        open={open}
        onOpen={noop}
        renaming={renaming}
        onRenaming={noop}
        selectedId={null}
        busy={new Set()}
        disabled={disabled}
        actions={group.tag === null ? [] : tagActions({ disabled, onRename: noop, onAddDevices: noop, onDelete: noop })}
        onSwitch={noop}
        onLevel={noop}
        onRename={noop}
        onTag={group.tag === null ? noop : undefined}
        onAddDevices={group.tag === null ? undefined : noop}
        onDeviceToggle={noop}
        onSelect={noop}
        deviceActions={() => []}
      />
    </div>
  );
}

CASES["ghar.pebble.busy"] = () => <Cell device={desk} busy />;
CASES["ghar.pebble.disabled"] = () => <Cell device={desk} disabled />;
CASES["ghar.pebble.unreachable"] = () => <Cell device={ceiling} />;
CASES["ghar.pebble.selected.plug"] = () => <Cell device={kettle} selected />;
CASES["ghar.pebble.glyphs"] = () => <Glyphs />;

CASES["ghar.group.mixed"] = () => <Group group={named("all lights")} />;
CASES["ghar.group.on"] = () => <Group group={withPower(named("reading"), true)} />;
CASES["ghar.group.off"] = () => <Group group={withPower(named("reading"), false)} />;
CASES["ghar.group.open"] = () => <Group group={named("ankur's room lights")} open />;
CASES["ghar.group.no-lights"] = () => <Group group={named("climate")} open />;
CASES["ghar.group.untagged"] = () => <Group group={named("Untagged")} open />;
CASES["ghar.group.renaming"] = () => <Group group={named("reading")} renaming />;
CASES["ghar.group.disabled"] = () => <Group group={named("reading")} open disabled />;
CASES["ghar.group.narrow"] = () => <Group group={named("ankur's room lights")} open width={400} />;

CASES["ghar.tagging.refused"] = () => (
  <TagDevicesDialog open target={{ kind: "new", preselected: [house[7]!.id] }} devices={house} taken={["reading"]} error="Creating porch: tag name already exists: porch" disabled={false} onClose={noop} onSubmit={async () => false} />
);

CASES["ghar.inspector.disabled"] = () => (
  <Inspector device={desk} tags={["all lights", "reading"]} width={360} renaming={false} onRenaming={noop} disabled onClose={noop} onSend={noop} onRename={noop} onTags={noop} onIdentify={noop} />
);

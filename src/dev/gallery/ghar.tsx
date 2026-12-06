import { Inspector } from "../../features/ghar/Inspector";
import { houseGroups, type HouseGroup } from "../../features/ghar/model";
import { tagActions } from "../../features/ghar/tagActions";
import type { CSSProperties } from "react";
import { Switch } from "../../shared/ui/Switch";
import { DevicePebble } from "../../features/ghar/Pebble";
import { TagGroup } from "../../features/ghar/TagGroup";
import type { GharDevice } from "../../types/ghar";
import { devices } from "../fixtures/ghar";
import { CASES } from "./cases";

/** Ghar's parts in the states a page cannot be put in by a URL: a command in flight, Ghar unreachable with its last reading on screen, every kind's glyph off and on, each partial state of a tag, a tag in a narrow column, a card open at two pebble sizes, the switch in each reading, and a selected cell beside unselected ones. */

const noop = () => undefined;
const house = devices("normal");
const groups = houseGroups(house);
const named = (name: string) => groups.find((group) => group.name === name)!;
const desk = house.find((device) => device.name === "Desk Lamp")!;
const bedside = house.find((device) => device.name === "Bedside Lamp")!;
const ceiling = house.find((device) => device.name === "Ceiling Light")!;
const kettle: GharDevice = { ...desk, id: "kettle", name: "Kettle", kind: "plug", capabilities: [{ capability: "on_off", config: {} }], state: { on: desk.state.on! }, tags: [] };
const withPower = (group: HouseGroup, on: boolean): HouseGroup => ({ ...group, devices: group.devices.map((device) => ({ ...device, state: { ...device.state, on: { value: on, changed_at: device.state.on?.changed_at ?? "" }, reachable: { value: true, changed_at: "" } } })) });

/** A device's pebble as a tag's grid draws it, alone. */
function Cell({ device, selected = false, busy = false, disabled = false }: { device: GharDevice; selected?: boolean; busy?: boolean; disabled?: boolean }) {
  return (
    <div style={{ width: 120 }}>
      <DevicePebble device={device} size={72} selected={selected} busy={busy} disabled={disabled} onToggle={noop} onSelect={noop} />
    </div>
  );
}

/** Every kind of device Ghar names, each as its pebble: the glyph table, off and on. */
function Glyphs() {
  const kinds: GharDevice["kind"][] = ["light", "plug", "switch", "fan", "air_purifier", "thermostat", "air_conditioner", "heat_pump", "temperature", "lock", "cover", "contact", "occupancy", "humidity", "speaker", "tv", "camera", "doorbell", "robot_vacuum", "other"];
  const of = (kind: GharDevice["kind"], on: boolean): GharDevice => ({ ...kettle, id: `${kind}-${on}`, name: kind.replace(/_/g, " "), kind, state: { on: { value: on, changed_at: "" } } });
  return (
    <div className="ghar-grid" style={{ width: 860, borderTop: 0, "--cell": "104px" } as CSSProperties}>
      {[false, true].flatMap((on) => kinds.map((kind) => <DevicePebble key={`${kind}-${on}`} size={72} device={of(kind, on)} onToggle={noop} onSelect={noop} />))}
    </div>
  );
}

/** A tag's card as the Ghar page draws it. */
function Group({ group, open = false, renaming = false, disabled = false, width = 720, pebble }: { group: HouseGroup; open?: boolean; renaming?: boolean; disabled?: boolean; width?: number; pebble?: number }) {
  return (
    <div className="ghar-list" style={{ width }}>
      <TagGroup
        group={group}
        layout={pebble === undefined ? { mode: "list" } : { mode: "open", pebble }}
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
        onDeviceLevel={noop}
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

CASES["ghar.card.96"] = () => <Group group={named("ankur's room lights")} pebble={96} width={420} />;
CASES["ghar.card.128"] = () => <Group group={named("reading")} pebble={128} />;
CASES["ghar.card.176"] = () => <Group group={named("reading")} pebble={176} width={860} />;

/** The shared switch in each reading, beside what it says. */
CASES["ghar.switch.states"] = () => (
  <div style={{ display: "grid", gridTemplateColumns: "auto auto", gap: "14px 16px", alignItems: "center", fontSize: 13 }}>
    {(
      [
        ["Off", { on: false }],
        ["On", { on: true }],
        ["Mixed", { on: true, mixed: true }],
        ["Off, unreachable", { on: false, disabled: true }],
        ["On, unreachable", { on: true, disabled: true }],
      ] as const
    ).flatMap(([name, props]) => [<Switch key={name} label={name} onChange={noop} {...props} />, <span key={`${name}-name`}>{name}</span>])}
  </div>
);

/** A cell that is the device in the inspector beside ones that are not: selected is the wash behind the cell, on is the pebble's own light. */
CASES["ghar.pebble.selected"] = () => (
  <div style={{ display: "flex", gap: 8 }}>
    <Cell device={desk} selected />
    <Cell device={desk} />
    <Cell device={bedside} selected />
    <Cell device={bedside} />
    <Cell device={ceiling} selected />
  </div>
);

CASES["ghar.inspector.disabled"] = () => (
  <Inspector device={desk} tags={["all lights", "reading"]} width={360} renaming={false} onRenaming={noop} disabled onClose={noop} onSend={noop} onRename={noop} onTags={noop} onIdentify={noop} />
);

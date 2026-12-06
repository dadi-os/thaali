import { useState, type CSSProperties } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { ActionList } from "../../shared/interaction/actions";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { REVEAL } from "../../shared/motion";
import { AnchoredMenu } from "../../shared/overlay/AnchoredMenu";
import { Button, IconButton } from "../../shared/ui/Button";
import { Caret } from "../../shared/ui/Caret";
import { Icon } from "../../shared/ui/Icon";
import { Switch } from "../../shared/ui/Switch";
import { Truncate } from "../../shared/ui/Truncate";
import type { GharDevice } from "../../types/ghar";
import { Slider, useDraft } from "./controls";
import { groupLine, isOn, isReachable, isSwitchable, ROOMY_PEBBLE, summarize, type HouseGroup } from "./model";
import { DevicePebble, Pebble, pressLabel } from "./Pebble";

/** Devices a tag's head row draws as small pebbles before it counts the rest as "+N", and their diameter in px. */
const HEAD_CAP = 6;
const HEAD_PEBBLE = 32;

/** A pebble's diameter in an opened row of the list, in px. */
const LIST_PEBBLE = 72;

export type TagGroupProps = {
  /** A tag with its devices, or the devices with no tag. */
  group: HouseGroup;
  /** A row of the list that opens onto its devices, or a card that is always open on them at one pebble size (px). */
  layout: { mode: "list" } | { mode: "open"; pebble: number };
  /** In the list, its devices are showing under it. */
  open: boolean;
  onOpen: (open: boolean) => void;
  /** The tag's name is a field. */
  renaming: boolean;
  onRenaming: (renaming: boolean) => void;
  /** The device in the inspector. */
  selectedId: string | null;
  /** The devices a command is in flight for. */
  busy: ReadonlySet<string>;
  /** Ghar is unreachable: the controls show their last reading and do nothing. */
  disabled: boolean;
  /** What the row's `...` button and a right-click on it offer ({@link tagActions}); empty for the devices with no tag. */
  actions: ActionList;
  /** Switch every light in the group: all off when any is on, else all on. */
  onSwitch: () => void;
  /** Every dimmable light in the group to one brightness, 1 to 100. */
  onLevel: (level: number) => void;
  onRename: (name: string) => void;
  /** Start a tag from these devices; given only for the devices with no tag. */
  onTag?: () => void;
  /** Open the list of devices to put under the tag; given only for a tag. */
  onAddDevices?: () => void;
  onDeviceToggle: (device: GharDevice, on: boolean) => void;
  /** One device to a brightness, 1 to 100. */
  onDeviceLevel: (device: GharDevice, level: number) => void;
  onSelect: (device: GharDevice) => void;
  /** What a right-click on a device's row offers ({@link deviceActions}). */
  deviceActions: (device: GharDevice) => ActionList;
};

/**
 * One group of the house as a glass card: a tag, or the devices that carry none. Its head reads the whole group: the name, how
 * many of its lights are on ("3 of 5 on") and how many devices Ghar cannot reach, the lit lights' mean brightness on a slider that
 * sets them all, and a switch that also reads mixed; the `...` button and a right-click offer the tag's actions. Under the head are
 * its devices, a grid of pebbles with their names, ending for a tag in a pebble that adds devices to it. In the list the grid is
 * closed until the name is pressed, and the head row draws the devices as small pebbles (each one switches its device) instead.
 */
export function TagGroup({ group, layout, open, onOpen, renaming, onRenaming, selectedId, busy, disabled, actions, onSwitch, onLevel, onRename, onTag, onAddDevices, onDeviceToggle, onDeviceLevel, onSelect, deviceActions }: TagGroupProps) {
  const summary = summarize(group.devices);
  const [level, setLevel] = useDraft(summary.level);
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null);
  const context = useContextActions(() => (actions.length === 0 ? null : actions));
  const bodyId = `ghar-devices-${group.key}`;
  const listed = layout.mode === "list";
  const pebble = layout.mode === "open" ? layout.pebble : LIST_PEBBLE;
  const roomy = pebble >= ROOMY_PEBBLE;
  const state = (
    <>
      <Truncate text={groupLine(summary)} style={{ flex: "0 999 auto", fontSize: 13, color: "var(--ink-muted)", fontVariantNumeric: "tabular-nums" }} />
      {summary.unreachable > 0 ? <Truncate text={`${summary.unreachable} unreachable`} style={{ flex: "0 999 auto", fontSize: 13, color: "var(--error)", fontVariantNumeric: "tabular-nums" }} /> : null}
    </>
  );
  const devices = (
    <div className="ghar-grid" data-roomy={roomy ? "" : undefined} style={{ "--cell": `${pebble + 32}px` } as CSSProperties}>
      {group.devices.map((device) => (
        <DevicePebble
          key={device.id}
          device={device}
          size={pebble}
          selected={selectedId === device.id}
          busy={busy.has(device.id)}
          disabled={disabled}
          onToggle={(next) => onDeviceToggle(device, next)}
          onLevel={roomy ? (next) => onDeviceLevel(device, next) : undefined}
          onSelect={() => onSelect(device)}
          actions={() => deviceActions(device)}
        />
      ))}
      {onAddDevices === undefined ? null : (
        <div className="ghar-cell">
          <button type="button" className="ghar-pebble ghar-pebble--add" aria-label={`Add devices to ${group.name}`} title={`Add devices to ${group.name}`} disabled={disabled} onClick={onAddDevices} style={{ width: pebble, height: pebble }}>
            <Icon name="plus" size={Math.round(pebble * 0.38)} />
          </button>
          <span className="ghar-cell__name" style={{ color: "var(--sage-text)" }}>
            Add
          </span>
        </div>
      )}
    </div>
  );
  return (
    <section aria-label={group.name} className="card ghar-card" data-layout={layout.mode}>
      <div {...context} className="ghar-row">
        <div className="ghar-row__lead">
          {renaming ? (
            <div style={{ display: "flex", alignItems: "center", height: 34, width: 240, maxWidth: "100%", padding: "0 12px", marginLeft: 6, borderRadius: 10, border: "1px solid var(--sage-line)", background: "var(--bone)" }}>
              <input
                className="cinp"
                aria-label="Tag name"
                defaultValue={group.name}
                autoComplete="off"
                spellCheck={false}
                autoFocus
                style={{ fontSize: 15, fontWeight: 600, color: "var(--ink)" }}
                onBlur={(event) => {
                  onRenaming(false);
                  onRename(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.currentTarget.blur();
                  } else if (event.key === "Escape") {
                    onRenaming(false);
                  }
                }}
              />
            </div>
          ) : !listed ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, padding: "12px 0 8px" }}>
              <Truncate text={group.name} style={{ fontSize: 17, fontWeight: 600, lineHeight: "22px" }} />
              <div style={{ display: "flex", gap: 10, minWidth: 0, lineHeight: "18px" }}>{state}</div>
            </div>
          ) : (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => onOpen(!open)}
              className="ui-trans ui-hover-fill"
              style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, height: 40, padding: "0 10px 0 0", borderRadius: 12, textAlign: "left", overflow: "hidden" }}
            >
              <span style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 28, height: 20, flex: "none", color: "var(--ink-muted)" }}>
                <Caret points={open ? "down" : "right"} line="card" />
              </span>
              <Truncate text={group.name} style={{ flex: "0 1 auto", fontSize: 15, fontWeight: 600 }} />
              {state}
            </button>
          )}
          {onTag === undefined ? null : (
            <Button tone="quiet" size="md" icon="plus" disabled={disabled} onClick={onTag}>
              Tag
            </Button>
          )}
        </div>
        {listed ? (
          <div className="ghar-row__lights">
            {group.devices.slice(0, HEAD_CAP).map((device) => {
              const switches = isSwitchable(device) && isReachable(device);
              return <Pebble key={device.id} device={device} size={HEAD_PEBBLE} label={pressLabel(device)} busy={busy.has(device.id)} disabled={switches && (disabled || busy.has(device.id))} onPress={() => (switches ? onDeviceToggle(device, !isOn(device)) : onSelect(device))} />;
            })}
            {group.devices.length > HEAD_CAP ? <span>{`+${group.devices.length - HEAD_CAP}`}</span> : null}
          </div>
        ) : null}
        {summary.dimmable ? (
          <div className="ghar-row__level">
            <div style={{ flex: 1, minWidth: 0 }}>
              <Slider
                value={level}
                color="var(--sage)"
                thickness={4}
                name={`${group.name} brightness`}
                text={`${Math.round(level)}%`}
                disabled={disabled}
                onDrag={setLevel}
                onCommit={(fraction) => onLevel(Math.max(1, Math.round(fraction * 100)))}
              />
            </div>
            <span style={{ fontSize: 12, color: "var(--ink-muted)", fontVariantNumeric: "tabular-nums", width: 34, flex: "none", textAlign: "right" }}>{summary.on > 0 || level > 0 ? `${Math.round(level)}%` : ""}</span>
          </div>
        ) : null}
        {actions.length > 0 ? (
          <IconButton
            className="ghar-row__more"
            icon="dots"
            label={`${group.name} options`}
            aria-haspopup="menu"
            aria-expanded={menuAnchor !== null}
            onClick={(event) => setMenuAnchor(event.currentTarget.getBoundingClientRect())}
          />
        ) : null}
        {summary.power === null ? null : (
          <span className="ghar-row__switch">
            <Switch on={summary.power !== "off"} mixed={summary.power === "mixed"} label={`${group.name} lights`} disabled={disabled} onChange={onSwitch} />
          </span>
        )}
      </div>
      <AnchoredMenu actions={actions} anchor={menuAnchor} onClose={() => setMenuAnchor(null)} />
      {listed ? (
        <AnimatePresence initial={false}>
          {open ? (
            <motion.div key="devices" id={bodyId} role="group" aria-label={`${group.name} devices`} style={{ overflow: "hidden" }} {...REVEAL}>
              {devices}
            </motion.div>
          ) : null}
        </AnimatePresence>
      ) : (
        <div role="group" aria-label={`${group.name} devices`} className="ghar-card__devices">
          {devices}
        </div>
      )}
    </section>
  );
}

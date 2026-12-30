import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "../shared/layout/shell/PageHeader";
import { deviceActions } from "../features/ghar/deviceActions";
import { Inspector } from "../features/ghar/Inspector";
import { allOff, houseGroups, houseLayout, houseLine, levelCommand, sectionLevelCommands, sectionSwitch, summarize, switchCommand, type HouseGroup } from "../features/ghar/model";
import { PairingSheet } from "../features/ghar/PairingSheet";
import { tagActions } from "../features/ghar/tagActions";
import { TagDevicesDialog, type TagDevicesTarget } from "../features/ghar/TagDevicesDialog";
import { TagGroup } from "../features/ghar/TagGroup";
import { useHouse } from "../features/ghar/useHouse";
import { ghar } from "../shared/api";
import { GHAR_DEVICES_KEY } from "../shared/api/ghar";
import { Page } from "../shared/layout/Page";
import { FADE } from "../shared/motion";
import { UndoRow } from "../shared/ui/UndoRow";
import { recordUndo, type Undoable } from "../contexts/undo";
import { Button, ButtonGroup } from "../shared/ui/Button";
import { Card } from "../shared/ui/Card";
import { StaleBanner, StateView } from "../shared/states/ModuleState";
import { Skeleton } from "../shared/ui/Skeleton";
import { useConnection } from "../shared/hooks/useConnection";
import { useModuleState } from "../shared/hooks/useModuleState";
import { useRetained } from "../shared/hooks/useRetained";
import { failureProps } from "../shared/lib/ux/moduleState";
import { patchOptimistic } from "../shared/lib/ux/optimistic";
import { formatRelative } from "../shared/lib/ux/time";
import type { GharCommand, GharDevice, GharTag } from "../types/ghar";

/** The page is wider than this before the inspector sits beside the list; narrower, it is a drawer over it. */
const DOCK_ABOVE = 900;

/** The inspector's width in px. */
const INSPECTOR_WIDTH = 360;

/** A tag waiting on the answer to "delete it?", with how many devices carry it. */
/** A tag just deleted, while its Undo stands where its card was: the place in the list, what to say and the undo that remakes it. */
type GoneTag = { at: number; text: string; entry: Undoable };

/** An element's content box in px, kept current as it resizes; zeros until it is in the page. */
function useBox(): [(element: HTMLElement | null) => void, { width: number; height: number }] {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (element === null) {
      return;
    }
    const measure = () => {
      const style = getComputedStyle(element);
      const padding = (side: "Left" | "Right" | "Top" | "Bottom") => parseFloat(style[`padding${side}`]) || 0;
      const width = Math.round(element.clientWidth - padding("Left") - padding("Right"));
      const height = Math.round(element.clientHeight - padding("Top") - padding("Bottom"));
      setBox((current) => (current.width === width && current.height === height ? current : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, box];
}

/** The page while Ghar answers: cards of the loaded list's row height, so nothing shifts when it arrives. */
function Loading() {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, gap: 10 }}>
      {[180, 140, 200, 120].map((width) => (
        <div key={width} className="card" style={{ flexDirection: "row", alignItems: "center", gap: 12, height: 58, padding: "0 14px 0 20px", flex: "none" }}>
          <Skeleton width={width} height={16} />
          <Skeleton width={64} height={12} />
          <div style={{ flex: 1 }} />
          <Skeleton width={44} height={32} radius={16} />
        </div>
      ))}
    </div>
  );
}

/**
 * Ghar: the house read by tag. The header says in one line how many lights are on, where, and how many devices Ghar cannot reach;
 * All off is there while a light is on. Under it is one card per tag, the widest first, each reading its partial state ("3 of 5 on")
 * and the lit lights' brightness, with a switch and a slider for the whole tag, over its devices as glass pebbles (a press switches
 * one). The cards fill the page: a house of few tags has every card open on its devices at the largest pebbles that fit; a house
 * of many is a list of rows that open ({@link houseLayout}). Devices with no tag are one last group that offers to tag them.
 * A device's name opens its inspector beside the list (a drawer when the page is narrow). `?device=` (from a toast) opens that
 * device; `?tag=` opens that tag. Commands, renames and tag changes show at once and are put back when Ghar refuses; a new tag,
 * which needs Ghar's id, waits for it. A command or write that fails is a toast ({@link useHouse}).
 */
export function GharPage() {
  const house = useHouse();
  const queryClient = useQueryClient();
  const { connected, devicesQuery } = house;
  const { state: connection } = useConnection();
  const location = useLocation();
  const [params] = useSearchParams();
  const focusId = params.get("device");
  const [wantedTag, setWantedTag] = useState<string | null>(() => params.get("tag"));
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [inspectedId, setInspectedId] = useState<string | null>(focusId);
  const [renamingDevice, setRenamingDevice] = useState(false);
  const [renamingTag, setRenamingTag] = useState<string | null>(null);
  const [pairing, setPairing] = useState<{ run: number } | null>(null);
  const [tagging, setTagging] = useState<{ target: TagDevicesTarget; run: number } | null>(null);
  const [goneTag, setGoneTag] = useState<GoneTag | null>(null);
  // Whether the side panel holds something, for an answer that comes back later.
  const sideTaken = useRef(false);

  useEffect(() => {
    if (focusId !== null) {
      setInspectedId(focusId);
      setPairing(null);
      setTagging(null);
    }
  }, [focusId, location.key]);

  const state = useModuleState(devicesQuery, (answer) => answer.devices.length === 0);
  const retry = () => void devicesQuery.refetch();

  const devices = devicesQuery.data?.devices ?? [];
  const groups = houseGroups(devices);
  const tagNames = groups.flatMap((group) => (group.tag === null ? [] : [group.tag.name]));
  const anyOn = summarize(devices).on > 0;
  const [listRef, box] = useBox();
  const layout = houseLayout(groups, box.width, box.height);
  const inspected = devices.find((device) => device.id === inspectedId) ?? null;
  const kept = state.kind === "ready" || state.kind === "empty";
  const disabled = !connected;

  const wanted = wantedTag === null ? undefined : groups.find((group) => group.tag?.name === wantedTag);
  useEffect(() => {
    if (wanted !== undefined) {
      setOpened((current) => new Set([...current, wanted.key]));
      setWantedTag(null);
    }
  }, [wanted]);

  const open = (key: string, next: boolean) => setOpened((current) => new Set(next ? [...current, key] : [...current].filter((other) => other !== key)));
  const select = (device: GharDevice) => {
    setInspectedId(device.id);
    setRenamingDevice(false);
    setPairing(null);
    setTagging(null);
  };
  const send = (device: GharDevice, command: GharCommand) => void house.run([{ id: device.id, command }]);
  /** A registry write that shows on the devices at once, and is put back when it fails; true when Ghar accepted it. */
  const change = (label: string, apply: (device: GharDevice) => GharDevice, action: () => Promise<unknown>) =>
    house.write(label, () => patchOptimistic<{ devices: GharDevice[] }>(queryClient, GHAR_DEVICES_KEY, (held) => ({ devices: held.devices.map(apply) }), action));
  const untag = (tagId: string) => (device: GharDevice) => ({ ...device, tags: device.tags.filter((tag) => tag.id !== tagId) });
  // The side panel holds one thing at a time: choosing a tag's devices or adding a device takes it from the inspector.
  const startTagging = (target: TagDevicesTarget) => {
    setTagging((current) => ({ target, run: (current?.run ?? 0) + 1 }));
    setPairing(null);
    setInspectedId(null);
  };
  const startPairing = () => {
    setPairing((current) => ({ run: (current?.run ?? 0) + 1 }));
    setTagging(null);
    setInspectedId(null);
  };

  const actionsFor = (group: HouseGroup, device: GharDevice) => {
    const { tag } = group;
    return deviceActions(device, {
      disabled,
      inTag: tag?.name,
      onIdentify: () => void house.write(`Identifying ${device.name}`, () => ghar.identify(device.id)),
      onRename: () => {
        select(device);
        setRenamingDevice(true);
      },
      onRemoveFromTag:
        tag === null
          ? undefined
          : () => void change(`Removing ${device.name} from ${tag.name}`, (other) => (other.id === device.id ? untag(tag.id)(other) : other), () => ghar.removeTagDevice(tag.id, device.id)),
    });
  };

  const renameTag = (tag: GharTag, name: string) => {
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed === tag.name) {
      return;
    }
    const label = `Renaming ${tag.name}`;
    if (devices.some((device) => device.tags.some((other) => other.id !== tag.id && other.name === trimmed))) {
      // Ghar's own refusal, in its words, without asking it.
      void house.write(label, () => Promise.reject(new Error(`tag name already exists: ${trimmed}`)));
      return;
    }
    void change(
      label,
      (device) => ({ ...device, tags: device.tags.map((other) => (other.id === tag.id ? { ...other, name: trimmed } : other)) }),
      () => ghar.renameTag(tag.id, trimmed),
    );
  };

  /** Deletes a tag at once (its devices stay): an Undo stands where its card was, and Cmd-Z remakes it on the same devices. A refused delete takes both back. */
  const removeTag = async (tag: GharTag, deviceIds: string[], at: number) => {
    const deleted = change(`Deleting ${tag.name}`, untag(tag.id), () => ghar.deleteTag(tag.id));
    const entry: Undoable = {
      label: `delete ${tag.name}`,
      undo: async () => {
        // The name is free only once Ghar has deleted it.
        if (await deleted) {
          await ghar.createTag(tag.name, deviceIds);
          void queryClient.invalidateQueries({ queryKey: ["ghar"] });
        }
      },
    };
    const forget = recordUndo(entry);
    setGoneTag({ at, text: `Deleted ${tag.name}; its devices stay`, entry });
    if (!(await deleted)) {
      forget();
      setGoneTag((current) => (current?.entry === entry ? null : current));
    }
  };

  /** Adding to a tag closes the panel at once; a refusal opens it again with the same devices ticked, unless something else has taken its place. */
  const submitTagging = (target: TagDevicesTarget, name: string, deviceIds: string[]): Promise<boolean> => {
    if (target.kind === "new") {
      return house.write(`Creating ${name}`, async () => {
        const created = await ghar.createTag(name, deviceIds);
        open(`tag:${created.id}`, true);
      });
    }
    const { tag } = target;
    void change(
      `Adding to ${name}`,
      (device) => (deviceIds.includes(device.id) && !device.tags.some((other) => other.id === tag.id) ? { ...device, tags: [...device.tags, tag] } : device),
      () => ghar.addTagDevices(tag.id, deviceIds),
    ).then((accepted) => {
      if (!accepted && sideTaken.current === false) {
        startTagging({ kind: "add", tag, preselected: deviceIds });
      }
    });
    return Promise.resolve(true);
  };

  /** A tag the house already has shows at once; one it does not is Ghar's to make, so that change waits. */
  const setTags = (device: GharDevice, names: string[]) => {
    const label = `Tagging ${device.name}`;
    const known = new Map(devices.flatMap((other) => other.tags.map((tag) => [tag.name, tag] as const)));
    const action = () => ghar.setDeviceTags(device.id, names);
    const tags = names.flatMap((name) => known.get(name) ?? []);
    void (tags.length === names.length ? change(label, (other) => (other.id === device.id ? { ...other, tags } : other), action) : house.write(label, action));
  };

  let body;
  if (state.kind === "loading") {
    body = <Loading />;
  } else if (state.kind === "offline") {
    body = (
      <Card style={{ flex: 1, minWidth: 0 }}>
        <StateView kind="offline" title="dadi is unreachable" detail="Waiting for the mesh to reconnect" />
      </Card>
    );
  } else if (state.kind === "module-offline") {
    body = (
      <Card style={{ flex: 1, minWidth: 0 }}>
        <StateView kind="module-offline" title="Ghar isn’t answering" detail="The home service is down. The other modules still work." service={`${state.error.service}.dadi`} status={state.error.status} onRetry={retry} />
      </Card>
    );
  } else if (state.kind === "error") {
    body = (
      <Card style={{ flex: 1, minWidth: 0 }}>
        <StateView kind="error" title="Ghar failed to answer" {...failureProps(state.error)} onRetry={retry} />
      </Card>
    );
  } else if (state.kind === "empty") {
    body = (
      <Card style={{ flex: 1, minWidth: 0 }}>
        <StateView kind="empty" title="No devices yet" detail="Add a device and it appears here, under its tags." />
      </Card>
    );
  } else {
    body = (
      <div ref={listRef} className="scroll ghar-list" style={{ flex: 1, minHeight: 0, paddingRight: 4 }}>
        <div className="ghar-house" data-mode={layout.mode} style={layout.mode === "open" ? ({ "--columns": layout.columns } as CSSProperties) : undefined}>
        {groups.map((group, index) => {
          const { tag } = group;
          return (
            <Fragment key={group.key}>
            {goneTag?.at === index ? <UndoAt gone={goneTag} onGone={() => setGoneTag(null)} /> : null}
            <TagGroup
              group={group}
              layout={layout}
              open={opened.has(group.key)}
              onOpen={(next) => open(group.key, next)}
              renaming={renamingTag === group.key}
              onRenaming={(next) => setRenamingTag(next ? group.key : null)}
              selectedId={inspected?.id ?? null}
              disabled={disabled}
              actions={
                tag === null
                  ? []
                  : tagActions({
                      disabled,
                      onRename: () => setRenamingTag(group.key),
                      onAddDevices: () => startTagging({ kind: "add", tag }),
                      onDelete: () => void removeTag(tag, group.devices.map((device) => device.id), groups.indexOf(group)),
                    })
              }
              onSwitch={() => void house.run(sectionSwitch(group.devices))}
              onLevel={(level) => void house.run(sectionLevelCommands(group.devices, level))}
              onRename={(name) => tag !== null && renameTag(tag, name)}
              onTag={tag === null ? () => startTagging({ kind: "new", preselected: group.devices.map((device) => device.id) }) : undefined}
              onAddDevices={tag === null ? undefined : () => startTagging({ kind: "add", tag })}
              onDeviceToggle={(device, next) => send(device, switchCommand(next))}
              onDeviceLevel={(device, level) => send(device, levelCommand(level))}
              onSelect={select}
              deviceActions={(device) => actionsFor(group, device)}
            />
            </Fragment>
          );
        })}
        {goneTag !== null && goneTag.at >= groups.length ? <UndoAt gone={goneTag} onGone={() => setGoneTag(null)} /> : null}
        </div>
      </div>
    );
  }

  const shownInspector = useRetained(inspected);
  const inspector =
    shownInspector === null ? undefined : (
      <Inspector
        device={shownInspector}
        tags={tagNames}
        width={INSPECTOR_WIDTH}
        renaming={renamingDevice}
        onRenaming={setRenamingDevice}
        disabled={disabled}
        onClose={() => setInspectedId(null)}
        onSend={(command) => send(shownInspector, command)}
        onRename={(name) => void change(`Renaming ${shownInspector.name}`, (device) => (device.id === shownInspector.id ? { ...device, name } : device), () => ghar.renameDevice(shownInspector.id, name))}
        onTags={(names) => setTags(shownInspector, names)}
        onIdentify={() => void house.write(`Identifying ${shownInspector.name}`, () => ghar.identify(shownInspector.id))}
      />
    );
  const shownPairing = useRetained(pairing);
  const shownTagging = useRetained(tagging);
  const side = tagging !== null ? "tag" : pairing !== null ? "pair" : inspected !== null ? "device" : null;
  const shownSide = useRetained(side);
  sideTaken.current = side !== null;
  const closeSide = () => {
    setInspectedId(null);
    setPairing(null);
    setTagging(null);
  };
  const aside =
    shownSide === "pair" && shownPairing !== null ? (
      <PairingSheet key={`pair-${shownPairing.run}`} open={pairing !== null} width={INSPECTOR_WIDTH} known={tagNames} devices={devices} onClose={() => setPairing(null)} onToggle={(device, next) => send(device, switchCommand(next))} />
    ) : shownSide === "tag" && shownTagging !== null ? (
      <TagDevicesDialog
        key={`tag-${shownTagging.run}`}
        target={shownTagging.target}
        width={INSPECTOR_WIDTH}
        devices={shownTagging.target.kind === "add" ? devices.filter((device) => !device.tags.some((tag) => shownTagging.target.kind === "add" && tag.id === shownTagging.target.tag.id)) : devices}
        taken={tagNames}
        disabled={disabled}
        onClose={() => setTagging(null)}
        onSubmit={(name, deviceIds) => submitTagging(shownTagging.target, name, deviceIds)}
      />
    ) : (
      inspector
    );

  return (
    <Page name="ghar" aside={aside} asideOpen={side !== null} onAsideClose={closeSide} asideWidth={INSPECTOR_WIDTH} dockAbove={DOCK_ABOVE}>
      {(room) => (
        <>
          <PageHeader
            title="Ghar"
            meta={state.kind === "ready" ? houseLine(devices) : undefined}
            trailing={
              kept && !(side !== null && !room.docked) ? (
                <ButtonGroup>
                  <AnimatePresence initial={false}>
                    {anyOn ? (
                      <motion.span key="all-off" style={{ display: "flex" }} {...FADE}>
                        <Button tone="sage" size="lg" icon="power" disabled={disabled} onClick={() => void house.run(allOff(devices))}>
                          All off
                        </Button>
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                  {devices.length > 0 ? (
                    <Button tone="sage" size="lg" disabled={disabled} onClick={() => startTagging({ kind: "new", preselected: [] })}>
                      New tag
                    </Button>
                  ) : null}
                  <Button tone="fill" size="lg" icon="plus" disabled={disabled} aria-expanded={pairing !== null} onClick={startPairing}>
                    Add device
                  </Button>
                </ButtonGroup>
              ) : undefined
            }
          />
          {state.kind === "ready" && state.stale !== null && connection === "connected" ? <StaleBanner text={`Showing what Ghar reported ${formatRelative(new Date(state.stale.since).toISOString())}`} onRetry={retry} /> : null}
          {body}
        </>
      )}
    </Page>
  );
}

/** The Undo of a deleted tag, standing in the list where its card was. */
function UndoAt({ gone, onGone }: { gone: GoneTag; onGone: () => void }) {
  return (
    <div style={{ flex: "1 0 100%", height: 40 }}>
      <UndoRow key={gone.text} entry={gone.entry} text={gone.text} onGone={onGone} />
    </div>
  );
}

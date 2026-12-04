import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "../shared/layout/shell/PageHeader";
import { deviceActions } from "../features/ghar/deviceActions";
import { Inspector } from "../features/ghar/Inspector";
import { allOff, houseGroups, houseLine, recentChanges, sectionLevelCommands, sectionSwitch, summarize, switchCommand, type HouseGroup } from "../features/ghar/model";
import { PairingSheet } from "../features/ghar/PairingSheet";
import { tagActions } from "../features/ghar/tagActions";
import { TagDevicesDialog, type TagDevicesTarget } from "../features/ghar/TagDevicesDialog";
import { TagGroup } from "../features/ghar/TagGroup";
import { useHouse } from "../features/ghar/useHouse";
import { ghar } from "../shared/api";
import { GHAR_RECENT_KEY } from "../shared/api/ghar";
import { Page } from "../shared/layout/Page";
import { FADE, RISE } from "../shared/motion";
import { ConfirmDialog } from "../shared/overlay/ConfirmDialog";
import { Button, ButtonGroup } from "../shared/ui/Button";
import { Card } from "../shared/ui/Card";
import { StaleBanner, StateView } from "../shared/states/ModuleState";
import { Skeleton } from "../shared/ui/Skeleton";
import { Truncate } from "../shared/ui/Truncate";
import { useConnection } from "../shared/hooks/useConnection";
import { useModuleState } from "../shared/hooks/useModuleState";
import { useRetained } from "../shared/hooks/useRetained";
import { failureProps } from "../shared/lib/ux/moduleState";
import { formatRelative } from "../shared/lib/ux/time";
import type { GharCommand, GharDevice, GharTag } from "../types/ghar";

/** The page is wider than this before the inspector sits beside the list; narrower, it is a drawer over it. */
const DOCK_ABOVE = 900;

/** The inspector's width in px. */
const INSPECTOR_WIDTH = 360;

/** How many of Ghar's newest events the Recent list reads, and how many lines it shows once the same action's events are merged. */
const RECENT_EVENTS = 40;
const RECENT_LINES = 6;

/** A tag waiting on the answer to "delete it?", with how many devices carry it. */
type DeletingTag = { tag: GharTag; count: number };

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
 * All off is there while a light is on. Under it is one card per tag, the widest first, each reading its partial state ("3 of 5 on"),
 * its lights as small glass pebbles and the lit lights' brightness, with a switch and a slider for the whole tag; opening a tag shows
 * its devices one level down as a grid of pebbles (a press switches one). Devices with no tag are one last group that offers to tag them. Recent lists what last changed and who changed it.
 * A device's name opens its inspector beside the list (a drawer when the page is narrow). `?device=` (from a toast) opens that
 * device; `?tag=` opens that tag.
 */
export function GharPage() {
  const house = useHouse();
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
  const [deleting, setDeleting] = useState<DeletingTag | null>(null);

  useEffect(() => {
    if (focusId !== null) {
      setInspectedId(focusId);
    }
  }, [focusId, location.key]);

  const state = useModuleState(devicesQuery, (answer) => answer.devices.length === 0);
  const retry = () => void devicesQuery.refetch();
  const eventsQuery = useQuery({ queryKey: GHAR_RECENT_KEY, queryFn: () => ghar.listRecentEvents(RECENT_EVENTS), enabled: connected });

  const devices = devicesQuery.data?.devices ?? [];
  const groups = houseGroups(devices);
  const tagNames = groups.flatMap((group) => (group.tag === null ? [] : [group.tag.name]));
  const anyOn = summarize(devices).on > 0;
  const recent = recentChanges(eventsQuery.data?.events ?? [], devices, RECENT_LINES);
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
  };
  const send = (device: GharDevice, command: GharCommand) => void house.run([{ id: device.id, command }]);
  const startTagging = (target: TagDevicesTarget) => setTagging((current) => ({ target, run: (current?.run ?? 0) + 1 }));

  const actionsFor = (group: HouseGroup, device: GharDevice) => {
    const { tag } = group;
    return deviceActions(device, {
      disabled,
      inTag: tag?.name,
      onToggle: (on) => send(device, switchCommand(on)),
      onIdentify: () => void house.write(`Identifying ${device.name}`, () => ghar.identify(device.id)),
      onRename: () => {
        select(device);
        setRenamingDevice(true);
      },
      onRemoveFromTag: tag === null ? undefined : () => void house.write(`Removing ${device.name} from ${tag.name}`, () => ghar.removeTagDevice(tag.id, device.id)),
      onInspect: () => select(device),
    });
  };

  const renameTag = (tag: GharTag, name: string) => {
    const trimmed = name.trim();
    if (trimmed.length > 0 && trimmed !== tag.name) {
      void house.write(`Renaming ${tag.name}`, () => ghar.renameTag(tag.id, trimmed));
    }
  };

  const removeTag = (tag: GharTag) => {
    setDeleting(null);
    void house.write(`Deleting ${tag.name}`, () => ghar.deleteTag(tag.id));
  };

  const submitTagging = (target: TagDevicesTarget, name: string, deviceIds: string[]) =>
    target.kind === "add"
      ? house.write(`Adding to ${name}`, () => ghar.addTagDevices(target.tag.id, deviceIds))
      : house.write(`Creating ${name}`, async () => {
          const created = await ghar.createTag(name, deviceIds);
          open(`tag:${created.id}`, true);
        });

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
      <div className="scroll ghar-list" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 10, paddingRight: 4 }}>
        {groups.map((group) => {
          const { tag } = group;
          return (
            <TagGroup
              key={group.key}
              group={group}
              open={opened.has(group.key)}
              onOpen={(next) => open(group.key, next)}
              renaming={renamingTag === group.key}
              onRenaming={(next) => setRenamingTag(next ? group.key : null)}
              selectedId={inspected?.id ?? null}
              busy={house.pending}
              disabled={disabled}
              actions={
                tag === null
                  ? []
                  : tagActions({
                      disabled,
                      onRename: () => setRenamingTag(group.key),
                      onAddDevices: () => startTagging({ kind: "add", tag }),
                      onDelete: () => setDeleting({ tag, count: group.devices.length }),
                    })
              }
              onSwitch={() => void house.run(sectionSwitch(group.devices))}
              onLevel={(level) => void house.run(sectionLevelCommands(group.devices, level))}
              onRename={(name) => tag !== null && renameTag(tag, name)}
              onTag={tag === null ? () => startTagging({ kind: "new", preselected: group.devices.map((device) => device.id) }) : undefined}
              onAddDevices={tag === null ? undefined : () => startTagging({ kind: "add", tag })}
              onDeviceToggle={(device, next) => send(device, switchCommand(next))}
              onSelect={select}
              deviceActions={(device) => actionsFor(group, device)}
            />
          );
        })}
        {recent.length === 0 ? null : (
          <section aria-label="Recent" style={{ display: "flex", flexDirection: "column", gap: 2, flex: "none", padding: "14px 14px 4px 16px" }}>
            <h3 className="ui-label" style={{ margin: "0 0 6px" }}>
              Recent
            </h3>
            {recent.map((change) => (
              <div key={change.id} style={{ display: "flex", alignItems: "baseline", gap: 12, minHeight: 26, fontSize: 13 }}>
                <Truncate text={change.text} style={{ flex: 1, minWidth: 0 }} />
                <span style={{ flex: "none", color: "var(--ink-muted)", whiteSpace: "nowrap" }}>{`${change.cause} · ${formatRelative(change.at)}`}</span>
              </div>
            ))}
          </section>
        )}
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
        onRename={(name) => void house.write(`Renaming ${shownInspector.name}`, () => ghar.renameDevice(shownInspector.id, name))}
        onTags={(names) => void house.write(`Tagging ${shownInspector.name}`, () => ghar.setDeviceTags(shownInspector.id, names))}
        onIdentify={() => void house.write(`Identifying ${shownInspector.name}`, () => ghar.identify(shownInspector.id))}
      />
    );
  const shownPairing = useRetained(pairing);
  const shownTagging = useRetained(tagging);
  const shownDeleting = useRetained(deleting);

  return (
    <Page name="ghar" aside={inspector} asideOpen={inspected !== null} onAsideClose={() => setInspectedId(null)} asideWidth={INSPECTOR_WIDTH} dockAbove={DOCK_ABOVE}>
      <PageHeader
        title="Ghar"
        meta={state.kind === "ready" ? houseLine(devices) : undefined}
        trailing={
          kept ? (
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
              <Button tone="fill" size="lg" icon="plus" disabled={disabled} onClick={() => setPairing((current) => ({ run: (current?.run ?? 0) + 1 }))}>
                Add device
              </Button>
            </ButtonGroup>
          ) : undefined
        }
      />
      {state.kind === "ready" && state.stale !== null && connection === "connected" ? <StaleBanner text={`Showing what Ghar reported ${formatRelative(new Date(state.stale.since).toISOString())}`} onRetry={retry} /> : null}
      <AnimatePresence initial={false}>
        {house.failure && tagging === null ? (
          <motion.div key="failure" role="alert" data-selectable style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 13, color: "var(--error)", flex: "none" }} {...RISE}>
            <span style={{ flex: 1, minWidth: 0 }}>{house.failure}</span>
            <Button tone="quiet" size="sm" onClick={house.dismiss}>
              Dismiss
            </Button>
          </motion.div>
        ) : null}
      </AnimatePresence>
      {body}
      {shownPairing === null ? null : (
        <PairingSheet
          key={shownPairing.run}
          open={pairing !== null}
          known={tagNames}
          devices={devices}
          onClose={() => setPairing(null)}
          onToggle={(device, next) => send(device, switchCommand(next))}
        />
      )}
      {shownTagging === null ? null : (
        <TagDevicesDialog
          key={shownTagging.run}
          open={tagging !== null}
          target={shownTagging.target}
          devices={shownTagging.target.kind === "add" ? devices.filter((device) => !device.tags.some((tag) => shownTagging.target.kind === "add" && tag.id === shownTagging.target.tag.id)) : devices}
          taken={tagNames}
          error={house.failure}
          disabled={disabled}
          onClose={() => setTagging(null)}
          onSubmit={(name, deviceIds) => submitTagging(shownTagging.target, name, deviceIds)}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={shownDeleting === null ? "" : `Delete ${shownDeleting.tag.name}?`}
        detail={shownDeleting === null ? "" : `It is removed from ${shownDeleting.count === 1 ? "its device" : `its ${shownDeleting.count} devices`}, which stay.`}
        confirmLabel="Delete tag"
        onCancel={() => setDeleting(null)}
        onConfirm={() => shownDeleting !== null && removeTag(shownDeleting.tag)}
      />
    </Page>
  );
}

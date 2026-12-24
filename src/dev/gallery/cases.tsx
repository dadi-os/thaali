import { PromptCard } from "../../shared/overlay/PromptCard";
import type { ReactNode } from "react";
import type { NasTask } from "../../shared/api/nas";
import { agentTasks, nasTasks } from "../fixtures/tasks";
import { terminalCapture } from "../fixtures/nas";
import { Badge } from "../../shared/ui/Badge";
import { Button, ButtonGroup, IconButton, Pill, type ButtonSize, type ButtonTone } from "../../shared/ui/Button";
import { pageAddress } from "../../features/agents/sessions";
import { TaskPreview } from "../../shared/components/Task/TaskPreview";
import { TaskRow } from "../../shared/components/Task/TaskRow";
import { TooltipBubble } from "../../shared/overlay/Tooltip";
import { Icon, ICON_NAMES } from "../../shared/ui/Icon";
import { Card } from "../../shared/ui/Card";
import { Expandable } from "../../shared/ui/Expandable";
import { CameraModal } from "../../shared/components/Thread/CameraModal";
import { StaleBanner, StateView } from "../../shared/states/ModuleState";
import { Toast } from "../../shared/overlay/Toast";
import { MemoryRouter } from "react-router-dom";
import { BlankTab } from "../../features/web/local/BlankTab";
import { menuActions } from "../../features/web/viewer/viewerActions";
import { MenuSurface } from "../../shared/overlay/Menu";
import type { ActionList } from "../../shared/interaction/actions";
import { fixtureTab, fixtureWorkspace } from "../fixtures/web";
import { Segmented } from "../../shared/ui/Segmented";
import { Skeleton } from "../../shared/ui/Skeleton";
import { Clamp, Truncate } from "../../shared/ui/Truncate";

/** Every gallery case by id, each the app's version of a design generator case (gen/gate.mjs). */
export const CASES: Record<string, () => ReactNode> = {};

/** The handler for a control whose case only shows its look. */
const noop = () => undefined;
const TONES: ButtonTone[] = ["sage", "quiet", "fill", "danger"];
const SIZES: ButtonSize[] = ["sm", "md", "lg", "xl"];

for (const tone of TONES) {
  for (const size of SIZES) {
    CASES[`button.${tone}.${size}`] = () => (
      <Button tone={tone} size={size}>
        Open thread
      </Button>
    );
  }
  CASES[`button.${tone}.pill`] = () => (
    <Button tone={tone} size="md" pill icon="retry">
      Retry
    </Button>
  );
}
for (const state of ["hover", "active", "focus"]) {
  CASES[`button.fill.md.${state}`] = () => <Button tone="fill">Open thread</Button>;
  CASES[`button.sage.md.${state}`] = () => <Button tone="sage">Edit</Button>;
}
/** Every tone at every size beside a Segmented, in one frame, for judging the family. */
CASES["button.family"] = () => (
  <div className="flex flex-col gap-3 p-6">
    {(["sage", "quiet", "fill", "danger"] as const).map((tone) => (
      <div key={tone} className="flex items-center gap-3">
        {(["xs", "sm", "md", "lg", "xl", "rail"] as const).map((size) => (
          <Button key={size} tone={tone} size={size} icon={size === "xs" ? undefined : "check"}>
            {tone} {size}
          </Button>
        ))}
        <Button tone={tone} size="md" disabled>
          disabled
        </Button>
        <IconButton icon="copy" label="Copy" />
      </div>
    ))}
    <Segmented
      label="View"
      value="day"
      onChange={noop}
      options={["day", "week"]}
    />
  </div>
);
CASES["button.group.equal"] = () => (
  <ButtonGroup>
    <Button tone="fill" size="lg" equal>
      Resume
    </Button>
    <Button tone="sage" size="lg" equal>
      Hand back
    </Button>
    <Button tone="danger" size="lg" equal>
      Stop
    </Button>
  </ButtonGroup>
);
CASES["button.fill.md.disabled"] = () => (
  <Button tone="fill" disabled>
    Open thread
  </Button>
);
CASES["button.sage.md.disabled"] = () => (
  <Button tone="sage" disabled>
    Edit
  </Button>
);
CASES["button.fill.md.selected"] = () => (
  <Button tone="fill" selected>
    Open thread
  </Button>
);
CASES["button.sage.md.selected"] = () => (
  <Button tone="sage" selected>
    Edit
  </Button>
);
CASES["button.icon.md.disabled"] = () => <IconButton icon="copy" label="Copy" disabled />;
CASES["button.icon.md.selected"] = () => <IconButton icon="copy" label="Copy" selected />;
CASES["icons.all"] = () => (
  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, color: "var(--ink)" }}>
    {ICON_NAMES.map((name) => (
      <span key={name} style={{ display: "flex" }}>
        <Icon name={name} size={22} />
      </span>
    ))}
  </div>
);
CASES["button.icon.md"] = () => <IconButton icon="copy" label="Copy" />;
CASES["button.icon.md.hover"] = () => <IconButton icon="copy" label="Copy" />;
CASES["button.icon.lg"] = () => <IconButton icon="close" label="Close" size={36} />;
CASES["button.pill.rest"] = () => (
  <Pill count={18}>All</Pill>
);
CASES["button.pill.active"] = () => (
  <Pill active count={18}>
    All
  </Pill>
);
CASES["button.pill.active.hover"] = CASES["button.pill.active"];
for (const option of ["Day", "Week", "Month"] as const) {
  CASES[`segmented.${option.toLowerCase()}`] = () => <Segmented options={["Day", "Week", "Month"]} value={option} onChange={noop} />;
}

for (const status of ["working", "idle", "asleep", "asking", "paused"] as const) {
  CASES[`badge.${status}`] = () => <Badge status={status} />;
}
CASES["text.label"] = () => <span className="ui-label">Right now</span>;
CASES["text.mono"] = () => <Truncate text="task/browser/3f2a91" className="ui-mono" />;
CASES["text.trunc"] = () => <Truncate text="application-manager-archive-1010" />;
CASES["text.clamp"] = () => (
  <Clamp text="Reading the October statement to check the two pending charges against last month" lines={2} style={{ fontSize: 13.5, lineHeight: "19px" }} />
);
CASES["skeleton.bar"] = () => <Skeleton width="100%" height={12} />;
CASES["card.plain"] = () => (
  <Card style={{ padding: 16, gap: 8 }}>
    <span style={{ fontSize: 15, fontWeight: 600 }}>Timeline</span>
    <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>5 sessions today</span>
  </Card>
);

CASES["banner.stale"] = () => <StaleBanner text="Showing what Nas reported 4 minutes ago" onRetry={noop} />;
CASES["state.error"] = () => (
  <div style={{ height: 220, display: "flex" }}>
    <StateView kind="error" title="Hath failed to answer" detail="GET /agents" service="hath" status={500} requestId="req_8f21c0" onRetry={noop} />
  </div>
);
CASES["state.error.compact"] = () => (
  <div style={{ height: 72, display: "flex" }}>
    <StateView kind="error" title="Hath failed to answer" detail="GET /agents · HTTP 500" compact onRetry={noop} />
  </div>
);
CASES["state.offline.dense"] = () => (
  <div style={{ height: 160, display: "flex" }}>
    <StateView kind="module-offline" title="Yaad isn’t answering" detail="yaad.dadi · HTTP 502" dense onRetry={noop} />
  </div>
);
CASES["state.empty"] = () => (
  <div style={{ height: 180, display: "flex" }}>
    <StateView kind="empty" title="No conversations yet" detail="Talk to Dadi to start one." />
  </div>
);

CASES["toast.info"] = () => <Toast kind="info" title="finance-specialist" body="Both pending charges are expected: Spotify and the gym." />;
CASES["toast.error"] = () => <Toast kind="error" title="Not sent, copied to your clipboard" body="hath failed while handling POST /router" />;
CASES["toast.ok.open"] = () => <Toast kind="ok" title="Password copied" body="It is cleared from the clipboard in 30 seconds." open />;
CASES["toast.stack"] = () => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 }}>
    <Toast kind="info" title="Saved to Chaavi" />
    <Toast kind="error" title="Couldn’t close the tab" body="timed out (web_outbox)" actions={[{ label: "Retry", fill: true, onRun: () => undefined }]} />
    <Toast kind="info" title="Deleted Example" actions={[{ label: "Undo", onRun: () => undefined }]} />
  </div>
);
CASES["toast.long.buttons"] = () => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 }}>
    <Toast kind="info" title="A very long title that has to be cut with an ellipsis before it reaches the buttons" body="A long body that runs to a second line and then past it, so it is cut there with the whole text in its tooltip rather than pushing the buttons." actions={[{ label: "Retry", fill: true, onRun: () => undefined }]} />
    <Toast kind="error" title="Couldn’t move the workspace" body="timed out" actions={[{ label: "Retry", fill: true, onRun: () => undefined }, { label: "Dismiss", fill: false, onRun: () => undefined }]} />
  </div>
);
/** The page menu of a tab that runs on this device, as its overlay view draws it: the viewer's own list, then the page's rows. `on` is tab full screen. */
function PageMenuCase({ on }: { on: boolean }) {
  const tab = { ...fixtureTab("m", "w", 0, false, "Interview", "https://meet.example.com/abc-defg-hij"), where: "local" as const, state: "live" as const, can_back: true };
  const list: ActionList = [
    ...menuActions(tab, { blocked: null, navigate: noop, copyAddress: noop, zoomIn: noop, zoomOut: noop, fullScreen: { on, toggle: noop }, pin: noop, close: noop }),
    "separator",
    { id: "find", label: "Find in page", icon: "search", shortcut: "mod+f", run: noop },
    { id: "print", label: "Print", icon: "download", run: noop },
    { id: "site-permissions", label: "Site permissions", icon: "shield", run: noop },
  ];
  return <MenuSurface actions={list} onChosen={noop} width={220} />;
}
CASES["web.menu.local"] = () => <PageMenuCase on={false} />;
CASES["web.menu.fullscreen"] = () => <PageMenuCase on />;
CASES["web.blank.empty"] = () => <BlankTabCase pins={0} />;
CASES["web.blank.pinned"] = () => <BlankTabCase pins={9} />;
/** The questions asked under the address bar. */
const PROMPTS = {
  "prompt.login": { module: "chaavi", title: "Save login to Chaavi?", body: "me@example.com on sso.example.com", actions: [{ label: "Save", fill: true }, { label: "Not now" }, { label: "Never for this site" }], edit: null },
  "prompt.permission": { module: null, title: "meet.example.com wants to use your camera", body: null, actions: [{ label: "Allow", fill: true }, { label: "Block" }], edit: null },
  "prompt.pin": { module: null, title: "Pinned address", body: null, actions: [], edit: { value: "https://docs.example.com/start", confirmLabel: "Confirm", error: "That is not a web address" } },
} as const;
for (const [name, prompt] of Object.entries(PROMPTS)) {
  CASES[name] = () => <PromptCard prompt={{ id: 1, ...prompt, actions: [...prompt.actions] }} onPress={noop} onSubmit={noop} />;
}

CASES["toast.info.hover"] = () => <Toast kind="info" title="finance-specialist" body="Both pending charges are expected: Spotify and the gym." />;

CASES["tooltip.bubble"] = () => (
  <div style={{ position: "relative", width: 260, height: 60 }}>
    <TooltipBubble style={{ position: "absolute", top: 8, left: 8 }}>application-manager-archive-1010</TooltipBubble>
  </div>
);
/** The fixture tasks the cases draw, by the state the case names. */
const TASKS = { working: "task/browser/3f2a91", waiting: "task/browser/d41e07", idle: "task/terminal/b7710c", asleep: "task/browser/8ecaaf" };
/** A task as Hath's session row and Nas's task describe it in the `asking` scenario. */
function taskFacts(id: string) {
  const nas = nasTasks("asking").find((task) => task.task === id);
  if (nas === undefined) {
    throw new Error(`no fixture task ${id}`);
  }
  const row = agentTasks("asking", nas.owner).find((task) => task.id === id);
  if (row === undefined) {
    throw new Error(`no session row for ${id}`);
  }
  return { nas, row };
}
/** A stand-in block for page content the gate does not draw: the design fills the frame with these. */
const placeholder = (width: number | string, height: number, radius = 6) => <span style={{ display: "block", width, height, borderRadius: radius, background: "rgba(44, 48, 42, 0.08)" }} />;
/** The preview of a task with stand-in content: the real screen is a live stream, so the gate fills the frame as the design draws it. */
export function previewOf(nas: NasTask) {
  const shortId = nas.task.replace(/^task\//, "");
  const label = `Open ${nas.kind} task ${shortId}`;
  if (nas.kind === "terminal") {
    return (
      <TaskPreview kind="terminal" caption={nas.resource ? `${shortId} · ${nas.resource}` : shortId} label={label} onOpen={noop}>
        <pre style={{ margin: 0, padding: "10px 12px", fontFamily: "var(--font-numeric)", fontSize: 11.5, lineHeight: "17px", height: "100%", overflow: "hidden", whiteSpace: "pre-wrap", overflowWrap: "anywhere", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
          <div>{terminalCapture().output}</div>
        </pre>
      </TaskPreview>
    );
  }
  return (
    <TaskPreview kind="browser" caption={pageAddress(nas.active_url)} label={label} onOpen={noop}>
      <div style={{ height: "100%", background: "linear-gradient(180deg, #f3f1ec, #e9e6df)", padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
        {placeholder("46%", 16)}
        {placeholder("78%", 10)}
        {placeholder("64%", 10)}
        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {placeholder(96, 30, 15)}
          {placeholder(70, 30, 15)}
        </div>
      </div>
    </TaskPreview>
  );
}
/** The preview of a fixture task in the `asking` scenario. */
function preview(id: string, width = 300) {
  const { nas } = taskFacts(id);
  return <div style={{ width }}>{previewOf(nas)}</div>;
}
/** A task row for a fixture task. */
function row(id: string, { paused = false } = {}) {
  const { nas, row: fact } = taskFacts(id);
  const task = paused ? { ...fact, status: "paused" as const } : fact;
  return <TaskRow task={task} owner={nas.owner} showOwner question={nas.state} />;
}
CASES["task.row.working"] = () => row(TASKS.working);
CASES["task.row.working.paused"] = () => row(TASKS.working, { paused: true });
CASES["task.row.waiting"] = () => row(TASKS.waiting);
CASES["task.row.idle"] = () => row(TASKS.idle);
CASES["task.row.asleep"] = () => row(TASKS.asleep);
CASES["task.row.working.hover"] = () => row(TASKS.working);
CASES["task.preview.browser"] = () => preview(TASKS.working);
CASES["task.preview.browser.hover"] = () => preview(TASKS.working);
CASES["task.preview.terminal"] = () => preview(TASKS.idle);
CASES["task.preview.browser.narrow"] = () => preview(TASKS.working, 200);
CASES["task.preview.browser.wide"] = () => preview(TASKS.working, 640);
CASES["task.preview.terminal.narrow"] = () => preview(TASKS.idle, 200);
CASES["task.preview.terminal.tall"] = () => preview(TASKS.idle, 640);

/** One disclosure in a state the case pins: open or not, with a body. */
function DisclosureDemo({ look, title, secondary, trailing, open, icon }: { look: "card" | "row" | "folder"; title: string; secondary?: string; trailing?: string; open: boolean; icon?: "check" }) {
  return (
    <Expandable look={look} title={title} secondary={secondary} trailing={trailing} icon={icon} open={open} onToggle={() => undefined}>
      {look === "folder" ? (
        <Expandable look="folder" title="dadi" trailing="1" open={false} onToggle={() => undefined} />
      ) : (
        <span className="text-[13px] text-ink-muted">Read yesterday’s charges and the pending ones, and message Ankur only if something is off.</span>
      )}
    </Expandable>
  );
}

/** The shared disclosure in every look and state, in a popover-wide column: the flow `disclosure` hovers and focuses some headers. */
CASES["disclosure.states"] = () => (
  <div style={{ width: 400, padding: 16, display: "flex", flexDirection: "column", gap: 6, background: "var(--bone)" }}>
    <DisclosureDemo look="card" title="Morning money check" secondary="Every day at 7:30 AM · last ran 10 hours ago" trailing="Done" open={false} />
    <DisclosureDemo look="card" title="Weekly spend summary" secondary="Sun at 6:00 PM" open={false} />
    <DisclosureDemo look="card" title="You" secondary="running 2 minutes ago · 6 tool calls" trailing="Running" open />
    <DisclosureDemo look="card" title="Compare the October statement with the September one and the budget sheet, line by line, and flag what moved" secondary="Yesterday · ran 4m" open={false} />
    <DisclosureDemo look="row" title="recall(query: “gym membership”)" open={false} />
    <DisclosureDemo look="row" title="Thinking" open />
    <DisclosureDemo look="folder" title="Development" trailing="3" open />
    <DisclosureDemo look="folder" icon="check" title="Done" trailing="4" open={false} />
  </div>
);

/** A camera for the gallery: a canvas painted with a soft scene, as a stream, so the modal shows a live view without a device. */
function paintedCamera(): Promise<MediaStream> {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const paint = () => {
    const g = canvas.getContext("2d")!;
    const sky = g.createLinearGradient(0, 0, 0, 720);
    sky.addColorStop(0, "#cfd8c4");
    sky.addColorStop(1, "#7f9472");
    g.fillStyle = sky;
    g.fillRect(0, 0, 1280, 720);
    g.fillStyle = "rgba(255,255,255,0.75)";
    g.font = "600 44px -apple-system, sans-serif";
    g.textAlign = "center";
    g.fillText("Camera preview", 640, 372);
  };
  paint();
  window.setInterval(paint, 100);
  return Promise.resolve(canvas.captureStream(10));
}

CASES["camera.modal"] = () => <CameraModal open onUse={() => undefined} onClose={() => undefined} openStream={paintedCamera} />;
CASES["camera.modal.denied"] = () => <CameraModal open onUse={() => undefined} onClose={() => undefined} openStream={() => Promise.reject(new DOMException("denied", "NotAllowedError"))} />;

function BlankTabCase({ pins }: { pins: number }) {
  const blank = { ...fixtureTab("blank", "w", 0, false, "", "about:blank"), where: "local" as const, state: "frozen" as const };
  const pinned = Array.from({ length: pins }, (_, i) => fixtureTab(`p${i}`, "w", i, true, i === 2 ? "A pinned page with a rather long title that is cut" : `Pinned ${i}`, `https://p${i}.example/`));
  const tree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [blank, ...pinned, { ...fixtureTab("r", "w", 1, false, "Recently used", "https://recent.example/"), last_used_at: "2026-12-02T00:00:00Z" }] };
  return (
    <MemoryRouter>
      <div style={{ position: "relative", width: 640, height: 420 }}>
        <BlankTab tree={tree} tab={blank} onOpen={() => undefined} />
      </div>
    </MemoryRouter>
  );
}

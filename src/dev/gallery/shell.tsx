import { useRef } from "react";
import { MemoryRouter } from "react-router-dom";
import { PageHeader } from "../../shared/layout/shell/PageHeader";
import { ConversationList } from "../../features/chat/list";
import { ConversationRow as RailRow } from "../../shared/components/Thread/ConversationRow";
import { Dock } from "../../features/chat/Dock";
import { RAIL_KEY_STEP_PX, RAIL_KEY_STEP_SHIFT_PX, RAIL_MAX_PX, RAIL_MIN_PX } from "../../features/chat/constants";
import { Splitter, type SplitState } from "../../shared/ui/Splitter";
import { TitleBar } from "../../shared/layout/shell/TitleBar";
import { Button } from "../../shared/ui/Button";
import { OfflineNotice } from "../../shared/states/OfflineNotice";
import type { DraftAttachment } from "../../shared/lib/content/attachments";
import type { Conversation, HistoryStatus } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";
import type { Scenario } from "../scenario";
import * as hath from "../fixtures/hath";
import { CASES } from "./cases";

/** The shell's cases: the title bar, the page header, the conversation rail in each of its states, its rows and handle, and the router dock. */

/** The agent whose conversation the rail highlights. */
const SELECTED = "finance-specialist";
const noop = () => undefined;

/** The fixtures' conversations, as the store holds them. */
function conversationsOf(scenario: Scenario): Conversation[] {
  return hath.threads(scenario).map(({ agent_id, agent_name, last_message, last_at, from_user }) => ({ agent_id, agent_name, last_message, last_at, from_user }));
}

/** The fixtures' unread counts, per agent. */
function unreadOf(scenario: Scenario): Record<string, number> {
  return Object.fromEntries(hath.threads(scenario).map((t) => [t.agent_id, t.unread]));
}

/** What the fixtures' agents are doing, per agent. */
function presenceOf(scenario: Scenario): PresenceMap {
  return Object.fromEntries(hath.agents(scenario).map((a) => [a.id, a.presence]));
}

/** The fixtures' agents' icons, per agent. */
function iconsOf(scenario: Scenario): Record<string, string> {
  return Object.fromEntries(hath.agents(scenario).map((a) => [a.id, a.icon]));
}

/** The user's messages to one agent in the fixtures: the draft texts the dock cases type. */
const USER_TEXTS = hath
  .messages("normal", "career-manager")
  .filter((m) => m.from_agent_id === null)
  .map((m) => m.content);
const DRAFT = USER_TEXTS[0]!;
const DRAFT_LONG = [...USER_TEXTS, ...USER_TEXTS, ...USER_TEXTS, ...USER_TEXTS].join("\n");
const ATTACHMENT: DraftAttachment = { id: 1, file: new File([], "october-statement.pdf", { type: "application/pdf" }), media_type: "application/pdf", sizeBytes: 184320, upload: { state: "staged" } };

type RailCase = {
  scenario: Scenario;
  width: number;
  history: HistoryStatus;
  /** Highlight the selected agent's row. */
  selected?: boolean;
  offline?: boolean;
  routing?: boolean;
  handle?: { dragging: boolean };
  /** Message under the failed state. */
  error?: string;
};

/** A handle that only shows its width and whether it is being dragged. */
function handleOf(width: number, dragging: boolean): SplitState {
  return { width, min: RAIL_MIN_PX, max: RAIL_MAX_PX, side: "start", axis: "x", step: RAIL_KEY_STEP_PX, stepShift: RAIL_KEY_STEP_SHIFT_PX, collapsed: false, collapsible: false, setCollapsed: noop, dragging, choose: noop, setDragging: noop, reset: noop };
}

/** The conversation rail as a case: search, list, dock and handle, 840 px tall. */
function Rail({ scenario, width, history, selected = false, offline = false, routing = false, handle = { dragging: false }, error }: RailCase) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const conversations = history === "loading" || history === "error" ? [] : conversationsOf(scenario);
  return (
    <MemoryRouter>
      <aside className="rail" style={{ width, height: 840 }}>
        <ConversationList
          conversations={conversations}
          selectedAgentId={selected ? SELECTED : null}
          historyStatus={history}
          historyError={error ?? null}
          onRetry={noop}
          presences={presenceOf(scenario)}
          icons={iconsOf(scenario)}
          unread={unreadOf(scenario)}
          offline={offline}
          wide={width >= 440}
          now={Date.now()}
          onOpenAgent={noop}
          onShowDetails={noop}
          onDismissKeyboard={noop}
        />
        <Dock
          open={false}
          routing={routing}
          offline={offline}
          draft=""
          onDraft={noop}
          attachments={[]}
          onRemoveAttachment={noop}
          onPickFiles={noop}
          onUpload={noop} onCamera={noop} onLinkFromBox={noop}
          onOpen={noop}
          onClose={noop}
          onSend={noop}
          textareaRef={ref}
        />
        <Splitter split={handleOf(width, handle.dragging)} label="Resize conversation list" />
      </aside>
    </MemoryRouter>
  );
}

for (const [name, notice] of [
  ["plain", null],
  ["reconnecting", <OfflineNotice key="r" text="Reconnecting to dadi…" />],
  ["unreachable", <OfflineNotice key="u" text="dadi unreachable" spin={false} />],
] as const) {
  CASES[`shell.titlebar.${name}`] = () => <TitleBar wordmark notice={notice} onHome={noop} />;
}

CASES["shell.pageheader.plain"] = () => (
  <MemoryRouter>
    <PageHeader title="Hath" />
  </MemoryRouter>
);
CASES["shell.pageheader.meta"] = () => (
  <MemoryRouter>
    <PageHeader title="Hath" meta="2 working · 18 agents" trailing={<Button tone="sage">Retry</Button>} />
  </MemoryRouter>
);
CASES["shell.pageheader.hover"] = () => (
  <MemoryRouter>
    <PageHeader title="Hath" meta="2 working · 18 agents" />
  </MemoryRouter>
);

for (const width of [260, 300, 420, 560]) {
  CASES[`rail.normal.${width}`] = () => <Rail scenario="normal" width={width} history="ready" selected />;
}
/** The agents a Now case draws from, with what each is doing in turn: working through a tool, waiting, thinking, or at rest with unread replies. */
const NOW_AGENTS = ["finance-specialist", "networking-specialist", "career-manager", "cse-335-specialist", "health-specialist", "coding-manager", "schedule-specialist", "resume-specialist", "dadi-project-manager", "education-specialist", "browser-manager", "robostangs-manager"];
const NOW_LONG = "application-wells-fargo-technology-summer-internship-software-engineering";
const NOW_ACTIVITIES = ["Reading gradescope.com", "Thinking", "Searching memory", "Searching the web for “CSE 335 syllabus fall 2026”"];
const NOW_IDLE = ["efficiency-specialist", "recruiter-specialist", "cse-300-specialist", "project-manager"];

/** The presence of the `i`th live agent of a Now case. */
function livePresence(i: number): PresenceMap[string] {
  const kind = i % 4;
  if (kind === 1) {
    return { state: "waiting", activity: "Waiting on career-manager", waiting_on: [{ kind: "agent", agent_id: "career-manager" }], since: new Date().toISOString() };
  }
  if (kind === 3) {
    return { state: "idle", activity: null, waiting_on: [], since: null };
  }
  return { state: "working", activity: NOW_ACTIVITIES[((i >> 1) + (i >> 2)) % NOW_ACTIVITIES.length]!, waiting_on: [], since: new Date().toISOString() };
}

/** The rail with `count` live agents in Now (the first one's name the long one when `long`) over four at rest; with none, the plain list. */
function NowRail({ count, width, long = false }: { count: number; width: number; long?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const live = NOW_AGENTS.slice(0, count).map((id, i) => (long && i === 0 ? NOW_LONG : id));
  const conversations: Conversation[] = [...live, ...NOW_IDLE].map((id, i) => ({ agent_id: id, agent_name: id, last_message: hath.threads("normal")[i % 8]!.last_message, last_at: new Date(Date.now() - (i * 41 + 3) * 60_000).toISOString(), from_user: i % 3 === 1 }));
  const presences: PresenceMap = Object.fromEntries(live.map((id, i) => [id, livePresence(i)]));
  const unread = Object.fromEntries(live.map((id, i) => [id, i % 4 === 3 ? (i % 3) + 1 : i === 0 ? 2 : 0]));
  return (
    <MemoryRouter>
      <aside className="rail" style={{ width, height: 840 }}>
        <ConversationList
          conversations={conversations}
          selectedAgentId={null}
          historyStatus="ready"
          historyError={null}
          onRetry={noop}
          presences={presences}
          icons={{ ...iconsOf("normal"), [NOW_LONG]: "briefcase", "recruiter-specialist": "envelope", "project-manager": "rocket" }}
          unread={unread}
          offline={false}
          wide={width >= 440}
          now={Date.now()}
          onOpenAgent={noop}
          onShowDetails={noop}
          onDismissKeyboard={noop}
        />
        <Dock open={false} routing={false} offline={false} draft="" onDraft={noop} attachments={[]} onRemoveAttachment={noop} onPickFiles={noop} onUpload={noop} onCamera={noop} onLinkFromBox={noop} onOpen={noop} onClose={noop} onSend={noop} textareaRef={ref} />
      </aside>
    </MemoryRouter>
  );
}

for (const count of [0, 1, 2, 3, 4, 5, 6, 12]) {
  for (const width of [260, 300, 560]) {
    CASES[`rail.now.${count}.${width}`] = () => <NowRail count={count} width={width} />;
  }
}
CASES["rail.now.long.300"] = () => <NowRail count={3} width={300} long />;
CASES["rail.now.long.260"] = () => <NowRail count={6} width={260} long />;

CASES["rail.loading.300"] = () => <Rail scenario="normal" width={300} history="loading" />;
CASES["rail.empty.300"] = () => <Rail scenario="empty" width={300} history="ready" />;
CASES["rail.offline.300"] = () => <Rail scenario="normal" width={300} history="ready" offline />;
CASES["rail.error.300"] = () => <Rail scenario="normal" width={300} history="error" error="hath failed while handling GET /threads" />;
CASES["rail.long.300"] = () => <Rail scenario="long" width={300} history="ready" />;
CASES["rail.many.300"] = () => <Rail scenario="many" width={300} history="ready" />;
CASES["rail.routing.300"] = () => <Rail scenario="normal" width={300} history="ready" routing />;
CASES["rail.handle.hover"] = () => <Rail scenario="normal" width={300} history="ready" />;
CASES["rail.handle.focus"] = () => <Rail scenario="normal" width={300} history="ready" />;
CASES["rail.handle.drag"] = () => <Rail scenario="normal" width={300} history="ready" handle={{ dragging: true }} />;

const ROW = conversationsOf("normal").find((c) => c.agent_id === SELECTED)!;
const ROW_ICON = hath.agents("normal").find((a) => a.id === SELECTED)!.icon;
const row = (selected: boolean, wide: boolean) => () => (
  <div style={{ width: 300, padding: "0 4px" }}>
    <RailRow conversation={ROW} icon={ROW_ICON} selected={selected} wide={wide} now={Date.now()} onOpen={noop} onShowDetails={noop} actions={{ unread: 0, stoppable: false, onOpenInHath: noop, onStop: noop }} />
  </div>
);
CASES["rail.row.rest"] = row(false, false);
CASES["rail.row.hover"] = row(false, false);
CASES["rail.row.active"] = row(false, false);
CASES["rail.row.selected"] = row(true, false);
CASES["rail.row.wide"] = row(false, true);

type DockCase = { open?: boolean; routing?: boolean; offline?: boolean; draft?: string; attachments?: DraftAttachment[]; height: number };

/** The dock in a 300 px frame like the rail's bottom, holding the state a case names. */
function DockFrame({ open = false, routing = false, offline = false, draft = "", attachments = [], height }: DockCase) {
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div style={{ position: "relative", width: 300, height, borderRadius: 14, border: "1px solid var(--glass-border)", background: "rgba(250,250,247,.55)", overflow: "hidden" }}>
      <Dock
        open={open}
        routing={routing}
        offline={offline}
        draft={draft}
        onDraft={noop}
        attachments={attachments}
        onRemoveAttachment={noop}
        onPickFiles={noop}
        onUpload={noop} onCamera={noop} onLinkFromBox={noop}
        onOpen={noop}
        onClose={noop}
        onSend={noop}
        textareaRef={ref}
      />
    </div>
  );
}

CASES["dock.idle"] = () => <DockFrame height={150} />;
CASES["dock.idle.hover"] = CASES["dock.idle"];
CASES["dock.idle.press"] = CASES["dock.idle"];
CASES["dock.idle.focus"] = CASES["dock.idle"];
CASES["dock.routing"] = () => <DockFrame height={150} routing />;
CASES["dock.offline"] = () => <DockFrame height={150} offline />;
CASES["dock.open.empty"] = () => <DockFrame height={190} open />;
CASES["dock.open.one"] = () => <DockFrame height={190} open draft="Check whether" />;
CASES["dock.open.three"] = () => <DockFrame height={230} open draft={DRAFT} />;
CASES["dock.open.many"] = () => <DockFrame height={330} open draft={DRAFT_LONG} />;
CASES["dock.open.attachment"] = () => <DockFrame height={320} open draft={DRAFT} attachments={[ATTACHMENT]} />;
CASES["dock.open.routing"] = () => <DockFrame height={230} open routing draft="Retry it." />;
CASES["dock.open.failed"] = () => <DockFrame height={230} open draft={DRAFT} />;
CASES["dock.open.send.hover"] = CASES["dock.open.one"];
CASES["dock.toggle.open"] = () => <DockFrame height={150} draft="" />;
CASES["dock.toggle.close"] = () => <DockFrame height={150} open draft="Check whether" />;

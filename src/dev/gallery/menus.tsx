import { useEffect, useRef, type ReactNode } from "react";
import { agentActions, reminderActions } from "../../features/agents/actions";
import { folderActions as chaaviFolderActions, itemActions } from "../../features/chaavi/actions";
import { deviceActions } from "../../features/ghar/deviceActions";
import { tagActions, tagSwitchActions } from "../../features/ghar/tagActions";
import { logActions } from "../../features/logs/actions";
import { planActions } from "../../features/planner/planActions";
import { taskActions as plannerTaskActions } from "../../features/planner/taskActions";
import { folderActions as webFolderActions, tabActions, workspaceActions, type WebActionHandlers } from "../../features/web/actions";
import { fileActions } from "../../features/web/file/fileActions";
import { pageMenuActions, EDIT, type PageMenuDeps, type PageMenuRequest } from "../../features/web/local/pageMenu";
import { menuActions, pageActions, pageRows, type ViewerActionDeps } from "../../features/web/viewer/viewerActions";
import { taskActions as helperTaskActions } from "../../shared/components/Task/actions";
import { attachActions, conversationActions, messageActions } from "../../shared/components/Thread/actions";
import type { ActionList } from "../../shared/interaction/actions";
import { contextMenuWidth } from "../../shared/overlay/ContextMenuHost";
import { MenuSurface } from "../../shared/overlay/Menu";
import type { AgentRecord, Reminder } from "../../types/hath";
import type { NasFileEntry, NasWebTab, NasWebTree } from "../../types/nas";
import type { Plan, Task } from "../../types/planner";
import { items } from "../fixtures/chaavi";
import { devices } from "../fixtures/ghar";
import { logEntries } from "../fixtures/nas";
import { agentTab, fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../fixtures/web";
import { CASES } from "./cases";

/** `?gallery=menu.all` draws every menu of the app with the shared {@link MenuSurface}; `?gallery=menu.states` draws one at rest, armed and selected. */

const noop = () => undefined;

type Panel = { name: string; actions: ActionList; width?: number };

function MenuPanel({ name, actions, width }: Panel) {
  return (
    <figure style={{ margin: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <figcaption className="ui-label">{name}</figcaption>
      <MenuSurface actions={actions} onChosen={noop} width={width ?? contextMenuWidth(actions)} />
    </figure>
  );
}

/** Lays the panels out and takes away the focus each menu gives its first control, so all are seen at rest. */
function Sheet({ children }: { children: ReactNode }) {
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  }, []);
  return <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 24, padding: 24, color: "var(--ink)" }}>{children}</div>;
}

const agent = { id: "a-bio", name: "biology-specialist" } as AgentRecord;
const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

const reminder: Reminder = { id: "r1", agent_id: agent.id, title: null, note: "Check the gradebook", next_run_at: at(2), recurrence: null, runs: 0 } as Reminder;
const conversation = { agent_id: agent.id, agent_name: agent.name, last_message: "Done", last_at: at(-1), from_user: false };

/** A message right-clicked on a code block that sits in a table cell, so both Copy code and Copy table show. */
function messageTarget(): Element {
  const table = document.createElement("table");
  table.innerHTML = '<tbody><tr><td><pre data-code-source="ls -la">ls -la</pre></td></tr></tbody>';
  return table.querySelector("pre")!;
}

const file: NasFileEntry = { name: "notes.md", path: "/var/home/ankur/Documents/notes.md", kind: "file", size: 1200, modified: at(-5), media_type: "text/markdown" };
/** The entry actions of the IDE, mirrored from src/features/web/file/ide/useEntryActions.tsx. */
function entryActions(entry: NasFileEntry | null, clicks = false): ActionList {
  return [
    { id: "ide.new-file", label: "New file", icon: "doc", run: noop },
    ...fileActions(entry === null ? [] : [entry], { onNewFolder: noop, onOpen: entry === null || clicks ? undefined : noop, onRename: noop, onMove: noop, onTrash: noop }),
    ...(entry === null
      ? []
      : [
          "separator" as const,
          ...(clicks ? [] : [{ id: "ide.open-tab", label: "Open in a new tab", icon: "external" as const, run: noop }]),
          ...(entry.kind === "file" ? [{ id: "ide.open-with", label: "Open with default app", icon: "external" as const, run: noop }] : []),
        ]),
  ];
}

/** The empty space of the file tree, mirrored from src/features/web/file/ide/index.tsx (`treeActions`). */
const treeEmpty: ActionList = [
  ...entryActions(null),
  "separator",
  { id: "ide.hidden", label: "Show hidden files", icon: "eye", selected: false, keepOpen: true, run: noop },
  { id: "ide.above", label: "Go to the folder above", icon: "folderOpen", run: noop },
];

/** A text file's "…": the document rows mirrored from src/features/web/file/ide/TextDoc.tsx (a previewable file, unsaved, changed in git), the rest from ide/Header.tsx. */
const fileTab: ActionList = [
  { id: "doc.find", label: "Find and replace", icon: "search", quick: true, shortcut: "mod+f", run: noop },
  { id: "doc.goto", label: "Go to line…", icon: "target", shortcut: "ctrl+g", run: noop },
  { id: "doc.wrap", label: "Soft wrap", icon: "wrap", selected: true, keepOpen: true, run: noop },
  { id: "doc.view.rendered", label: "Rendered", icon: "eye", selected: false, run: noop },
  { id: "doc.view.code", label: "Code", icon: "code", selected: true, run: noop },
  { id: "doc.save", label: "Save now", icon: "check", shortcut: "mod+s", run: noop },
  { id: "doc.head", label: "Show uncommitted changes", icon: "pulse", run: noop },
  "separator",
  { id: "ide.reveal", label: "Reveal in file tree", icon: "folder", shortcut: "mod+shift+e", run: noop },
  { id: "ide.copy-path", label: "Copy path", icon: "copy", shortcut: "mod+shift+c", run: noop },
  { id: "ide.copy-link", label: "Copy file link", icon: "link", quick: true, shortcut: "mod+alt+c", run: noop },
  { id: "ide.search", label: "Search in files", icon: "search", shortcut: "mod+alt+f", run: noop },
  "separator",
  ...entryActions(file).filter((one) => one === "separator" || !["file.open", "file.copy-link", "file.copy-path"].includes(one.id)),
];

/** Mirrored from src/features/web/terminal/index.tsx (a live shell with no helper). */
const terminal: ActionList = [
  { id: "find", label: "Find in scrollback", icon: "search", quick: true, shortcut: "mod+f", run: noop },
  { id: "clear", label: "Clear screen", icon: "eraser", detail: "The shell and its history are untouched", shortcut: "mod+alt+k", run: noop },
  { id: "copy-link", label: "Copy tab link", icon: "link", quick: true, shortcut: "mod+shift+l", run: noop },
  "separator",
  { id: "end", label: "End shell", icon: "power", detail: "Closes the tab and everything running in it", destructive: true, confirm: "Press again to end it", run: noop },
];

/** The Yaad kind filter, mirrored from src/pages/YaadPage.tsx. */
const yaadKinds: ActionList = [
  { id: "kind.all", label: "Everything", icon: "graph", selected: false, count: 128, run: noop },
  "separator",
  { id: "kind.person", label: "People", icon: "people", selected: false, count: 24, run: noop },
  { id: "kind.place", label: "Places", icon: "map", selected: false, count: 11, run: noop },
  { id: "kind.memory", label: "Memories", icon: "brain", selected: true, count: 63, run: noop },
  { id: "kind.plan", label: "Plans", icon: "cal", selected: false, count: 17, run: noop },
  { id: "kind.task", label: "Tasks", icon: "checklist", selected: false, count: 13, run: noop },
];

const task: Task = { id: "k1", title: "Submit lab 4", body: null, opens_on: null, closes_at: at(5), done: false, verified_at: null, created_at: at(-48), updated_at: at(-2), past_due: false, hub: null, owner: agent.id };
const plan: Plan = { id: "p1", title: "Study group", body: null, rsvp: "yes", start_at: at(24), end_at: at(25), all_day: false, time_zone: null, attended: null, place: null, hub: null, owner: agent.id, notes: [], join_url: "https://msu.zoom.us/j/123456789" };

/** Web tree for the sidebar menus: a pinned tab away from its bookmark, a folder, and an agent's workspace with one tab. */
const away = fixtureTab("t1", "w1", 0, true, "Gradebook", "https://canvas.example.edu/courses/201/grades", { pinned_url: "https://canvas.example.edu/courses/201" });
const theirs = fixtureTab("t2", "w-agent", 0, false, "Search results", "https://scholar.example.org/q", agentTab(4, "research-specialist"));
const tree: NasWebTree = {
  rev: 1,
  workspaces: [fixtureWorkspace("w1", "School", 0), fixtureAgentWorkspace("w-agent", "research-specialist", 0, true)],
  folders: [{ id: "f1", workspace_id: "w1", name: "Biology", order: 1 }],
  tabs: [away, theirs],
};
const handlers: WebActionHandlers = { rename: noop, remove: noop, closeTab: noop, deleteTab: noop, updatePinned: noop, placeWorkspace: noop, placeTab: noop, renameFolder: noop, deleteFolder: noop, placeFolder: noop, moveTab: noop, returnHome: noop };

const viewed: NasWebTab = fixtureTab("t3", "w1", 1, false, "Interview", "https://meet.example.com/abc-defg-hij", { can_back: true });
const local: NasWebTab = { ...viewed, where: "local" };
const boxDeps: ViewerActionDeps = { blocked: null, navigate: noop, copyAddress: noop, zoomIn: noop, pin: noop, close: noop };
const localDeps: ViewerActionDeps = { blocked: null, navigate: noop, copyAddress: noop, zoomIn: noop, zoomOut: noop, fit: noop, pin: noop, close: noop };

/** The local page's own toolbar rows, mirrored from src/features/web/local/LocalViewer.tsx (`pageActions`, `defaultBrowserActions`). */
const localPageRows: ActionList = [
  "separator",
  { id: "find", label: "Find in page", icon: "search", quick: true, shortcut: "mod+f", run: noop },
  { id: "fill", label: "Fill from Chaavi", icon: "key", shortcut: "mod+\\", run: noop },
  { id: "print", label: "Print", icon: "download", run: noop },
  { id: "site-permissions", label: "Site permissions", icon: "shield", run: noop },
  { id: "extensions", label: "Extensions", icon: "puzzle", run: noop },
];
const defaultBrowser: ActionList = ["separator", { id: "default-browser", label: "Make Dadi your default browser", icon: "globe", run: noop }];

const clickDeps: PageMenuDeps = {
  page: [...pageRows(local, localDeps), "separator", ...localPageRows.filter((entry) => entry !== "separator" && (entry.id === "find" || entry.id === "print"))],
  searchName: "Google",
  open: noop,
  copy: noop,
  search: noop,
  engine: noop,
  fill: noop,
};
const click: PageMenuRequest = { id: 1, tab: "t3", x: 0, y: 0, link: "", media: "", source: "", hasImage: false, selection: "", editable: false, edit: 0, misspelled: "", suggestions: [], pageUrl: local.url, inspect: false };
const clicked = (over: Partial<PageMenuRequest>) => pageMenuActions({ ...click, ...over }, clickDeps);

/** A downloads list as the viewers build it, mirrored from src/features/web/viewer/Viewer.tsx and local/LocalViewer.tsx; `done` and `going` are what each says of a row. */
const downloads = (done: string, going: string): ActionList => [
  { id: "d1", label: "lab4-handout.pdf", icon: "download", detail: done, run: noop },
  { id: "d2", label: "lecture-slides-week-12.pptx", icon: "download", detail: going, disabledReason: "Still downloading", run: noop },
  { id: "d3", label: "dataset.csv", icon: "download", detail: "The download failed", disabledReason: "The download failed", run: noop },
];

function panels(): Panel[] {
  const [light, lamp] = devices("normal") as [ReturnType<typeof devices>[number], ReturnType<typeof devices>[number]];
  const login = items("normal")[1]!;
  return [
    {
      // Mirrors src/shared/interaction/contextMenu.ts (fieldActions, an editable field with a selection).
      name: "M1 · text field",
      actions: [
        { id: "cut", label: "Cut", icon: "scissors", quick: true, shortcut: "mod+x", run: noop },
        { id: "copy", label: "Copy", icon: "copy", quick: true, shortcut: "mod+c", run: noop },
        { id: "paste", label: "Paste", icon: "clipboard", quick: true, shortcut: "mod+v", run: noop },
        "separator",
        { id: "select-all", label: "Select all", icon: "checklist", shortcut: "mod+a", run: noop },
      ],
    },
    // Mirrors src/shared/interaction/contextMenu.ts (selectionActions).
    { name: "M2 · selection", actions: [{ id: "copy", label: "Copy selection", icon: "copy", quick: true, shortcut: "mod+c", run: noop }] },
    { name: "M3 · agent node", actions: agentActions(agent) },
    { name: "M4 · reminder", actions: reminderActions(reminder, { onCancel: noop }) },
    {
      // Stop row mirrors src/features/agents/sheet/HelperTasks.tsx, joined as src/shared/components/Task/TaskRow.tsx does.
      name: "M5 · helper task",
      actions: [...helperTaskActions("task/browser/3f2a91"), "separator", { id: "task.stop", label: "Stop task", icon: "power", destructive: true, run: noop }],
    },
    { name: "M6 · conversation", actions: conversationActions(conversation, { unread: 2, stoppable: true, onShowDetails: noop, onOpenInHath: noop, onStop: noop }) },
    { name: "M7 · message (code + table)", actions: messageActions({ seq: 1, from_user: false, content: "Run `ls -la`", at: at(-1) }, messageTarget()) },
    // src/shared/components/Files/FileLink.tsx
    { name: "M8 · file link", actions: fileActions([file], {}) },
    { name: "M9 · attach +", actions: attachActions({ onCamera: noop, onUpload: noop }), width: 210 },
    // Mirrors src/features/chat/work/WorkEntries.tsx (MonoWell).
    { name: "M10 · tool text", actions: [{ id: "work.copy", label: "Copy result", icon: "copy", run: noop }] },
    // Mirrors src/features/chat/work/WorkEntries.tsx (CallInput).
    { name: "M11 · tool input", actions: [{ id: "work.copy-input", label: "Copy input", icon: "copy", run: noop }] },
    { name: "M12 · chaavi folder", actions: chaaviFolderActions("Development", true, { busy: false, add: noop, rename: noop, remove: noop, removes: "Its 2 items move to No folder; folders inside stay" }) },
    { name: "M13 · chaavi item", actions: itemActions(login, { edit: noop, toggleFavorite: noop, remove: noop }) },
    {
      // Mirrors src/features/chaavi/ItemDetail.tsx (FieldRow, a hidden password).
      name: "M14 · chaavi field",
      actions: [
        { id: "copy", label: "Copy password", icon: "copy", quick: true, run: noop },
        { id: "reveal", label: "Reveal password", icon: "eye", quick: true, run: noop },
      ],
    },
    {
      // Mirrors src/shared/ui/Breadcrumb.tsx (the folded steps).
      name: "M15 · breadcrumb fold",
      width: 220,
      actions: ["home", "ankur", "School"].map((label, index) => ({ id: `crumb-${index}`, label, icon: "folder" as const, run: noop, disabledReason: index === 0 ? "Not a place to open" : undefined })),
    },
    { name: "M16 · home light", actions: deviceActions(light, { disabled: false, onIdentify: noop, onInspect: noop, openLabel: "Open in Ghar" }) },
    { name: "M17 · home tag", actions: tagSwitchActions({ name: "Reading", onOpen: noop }) },
    { name: "M18 · ghar tag header", actions: tagActions({ disabled: false, onRename: noop, onAddDevices: noop, onDelete: noop }) },
    { name: "M19 · ghar device in tag", actions: deviceActions(lamp, { disabled: false, inTag: "Reading", onIdentify: noop, onRename: noop, onRemoveFromTag: noop }) },
    {
      // Mirrors src/features/logs/LogsCard.tsx (ServiceMenu).
      name: "M20 · logs services",
      width: 200,
      actions: [
        { id: "service.all", label: "All services", icon: "server", selected: false, keepOpen: true, run: noop },
        ...["hath", "nas", "yaad", "ghar"].map((name) => ({ id: `service.${name}`, label: name, icon: "server" as const, selected: name === "nas", keepOpen: true, run: noop })),
      ],
    },
    { name: "M21 · log line", actions: logActions(logEntries("normal")[0]!, { onFilterService: noop }) },
    { name: "M22 · yaad kinds", actions: yaadKinds, width: 200 },
    { name: "M23 · checklist task", actions: plannerTaskActions(task, { agent, message: noop }) },
    { name: "M24 · planner due line", actions: plannerTaskActions(task, { agent, tick: noop, message: noop }) },
    // Mirrors src/features/planner/PlannerWidget.tsx (DueLine, several past due).
    { name: "M25 · several due", actions: [{ id: "open-planner", label: "Show in Planner", detail: "Tick or message each past-due task there", icon: "list", run: noop }] },
    { name: "M26 · plan", actions: planActions(plan, { agent, now: new Date(), setAttended: noop, setRsvp: noop, message: noop, join: noop, copyLink: noop, showInYaad: noop }) },
    // Mirrors src/features/planner/JoinLink.tsx (CallLink).
    { name: "M27 · call link", actions: [{ id: "copy-link", label: "Copy link", icon: "copy", run: noop }] },
    { name: "M28 · sidebar tab (yours)", actions: tabActions(tree, away, handlers) },
    { name: "M29 · sidebar tab (agent’s)", actions: tabActions(tree, theirs, handlers) },
    { name: "M30 · sidebar folder", actions: webFolderActions(tree.folders[0]!, handlers) },
    { name: "M31 · sidebar workspace", actions: workspaceActions(tree, tree.workspaces[0]!, handlers) },
    { name: "M32 · file tree row", actions: entryActions(file, true) },
    { name: "M33 · file tree empty", actions: treeEmpty },
    // src/features/web/file/ide/Folder.tsx offers the entry's actions with clicks off.
    { name: "M34 · folder view row", actions: entryActions(file) },
    { name: "M35 · file tab …", actions: fileTab, width: 250 },
    { name: "M36 · terminal …", actions: terminal, width: 250 },
    { name: "M37 · box page right-click", actions: pageActions(viewed, boxDeps) },
    { name: "M38 · box toolbar …", actions: menuActions(viewed, boxDeps), width: 220 },
    { name: "M39 · box downloads", actions: downloads("Open in the box", "40%"), width: 260 },
    { name: "M40 · local toolbar …", actions: [...menuActions(local, localDeps), ...localPageRows, ...defaultBrowser], width: 220 },
    { name: "M41a · local page", actions: clicked({}) },
    { name: "M41b · local link", actions: clicked({ link: "https://example.com/reading" }) },
    { name: "M41c · local image", actions: clicked({ media: "image", source: "https://example.com/figure.png", hasImage: true }) },
    { name: "M41d · local field (spelling, rich)", actions: clicked({ editable: true, edit: EDIT.undo | EDIT.cut | EDIT.copy | EDIT.paste | EDIT.selectAll | EDIT.rich, misspelled: "recieve", suggestions: ["receive"] }) },
    { name: "M41e · local selection (inspect)", actions: clicked({ selection: "cellular respiration in the mitochondria", inspect: true }) },
    { name: "M42 · local downloads", actions: downloads("Show in folder", "Downloading"), width: 280 },
  ];
}

CASES["menu.all"] = () => (
  <Sheet>
    {panels().map((panel) => (
      <MenuPanel key={panel.name} {...panel} />
    ))}
  </Sheet>
);

/** The terminal menu with its destructive row pressed once; the row lets go by itself after a few seconds. */
function Armed() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>(".menu-item[data-danger]")?.click();
  }, []);
  return (
    <div ref={ref}>
      <MenuPanel name="Armed (pressed once)" actions={terminal} width={250} />
    </div>
  );
}

CASES["menu.states"] = () => (
  <Sheet>
    <MenuPanel name="At rest" actions={terminal} width={250} />
    <Armed />
    <MenuPanel name="Selected row with counts (Yaad kinds)" actions={yaadKinds} width={200} />
  </Sheet>
);

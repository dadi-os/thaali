import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { FADE, SLOW_S, sheetMotion } from "../../shared/motion";
import { hath, nas } from "../../shared/api";
import type { AgentRecord, WorkBlock } from "../../types/hath";
import { AgentPopover } from "../agents/AgentPopover";
import { useThread } from "./work/useThread";
import { HostPin } from "./HostPin";
import { pickLiveTasks, tasksRefetchInterval } from "../agents/sessions";
import { useConnection } from "../../shared/hooks/useConnection";
import { useLingering } from "../../shared/hooks/useLingering";
import { AGENTS_QUERY_KEY, agentsQueryOptions } from "../../shared/hooks/useEvents";
import { isMeshOnline } from "../../shared/api";
import {
  addOptimistic,
  clearLiveChat,
  getChatState,
  hydrateThreadMessages,
  ingestLiveMessage,
  markFailed,
  markPending,
  mergeConversations,
  openAgent,
  openList,
  removeMessage,
  resolveOptimistic,
  setHistoryState,
  subscribeChat,
  type ChatMessage,
} from "../../contexts/chat";
import { DADI_DRAFT_KEY, loadDraft, saveDraft } from "../../contexts/drafts";
import { getDockRequests, subscribeDock } from "../../contexts/dock";
import { getReplyRequest, getReplyRequests, subscribeReply } from "../../contexts/reply";
import { quoteText, withQuote } from "../../shared/components/Thread/replyQuote";
import { useDismiss } from "../../shared/interaction/dismiss";
import { useShortcut } from "../../shared/interaction/shortcuts";
import { failureTarget, pushToast } from "../../contexts/toasts";
import {
  getPresence,
  isRouting,
  setLocalSend,
  subscribePresence,
} from "../../contexts/presence";
import {
  filesToDraftAttachments,
  MAX_ATTACHMENTS,
  revokeDraftPreviews,
  type DraftAttachment,
  type DraftUpload,
} from "../../shared/lib/content/attachments";
import type { NasFileEntry } from "../../types/nas";
import { FileModal } from "../../shared/components/Files";
import { insertLinks, messageWithLinks, pickerStart, uploadDrafts, UploadFailed } from "./inbox";
import { logLine } from "../../shared/lib/log";
import { hydrateHistory } from "../../shared/hooks/useEvents";
import { reportSendFailure } from "./sendFailure";
import { Composer } from "../../shared/components/Thread/Composer";
import { CameraModal } from "../../shared/components/Thread/CameraModal";
import { THREAD_HEADER_PX, ThreadHeader } from "../../shared/components/Thread/ThreadHeader";
import {
  COMPOSER_GAP,
  TEXTAREA_MAX_PX,
  LIST_REFRESH_MS,
  THREAD_REFRESH_MS,
  PIN_LINGER_MS,
} from "./constants";
import { Dock } from "./Dock";
import { distanceFromBottom, FOLLOW_PX, followsAfterScroll, READER_SCROLL_MS } from "./thread/follow";
import { ConversationList, WIDE_ROW_PX } from "./list";
import { newestShows, ThreadFloat } from "./ThreadFloat";
import { useRailWidth } from "./railWidth";
import { Splitter } from "../../shared/ui/Splitter";
import { ThreadView } from "./thread";
import { StateView } from "../../shared/states/ModuleState";
import { ThreadSearchBar } from "./thread/SearchBar";
import { useThreadSearch } from "./thread/search";
import { ThreadSkeleton } from "./thread/ThreadSkeleton";
import { useMarkRead } from "./useMarkRead";

/** What the open thread can show of its agent, from GET /agents, the one source of its name and record. */
type OpenAgent =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; agent: AgentRecord; agents: AgentRecord[] };

/**
 * Resolve the open thread's agent from the agents query: the record (kept through a failed background refetch, so one
 * missed answer never takes the thread away), still loading, or the query's real error when nothing was ever read (an id
 * the list does not hold is an error, not a blank name).
 * Null when no thread is open.
 */
function resolveOpenAgent(
  agentId: string | null,
  query: UseQueryResult<AgentRecord[]>,
): OpenAgent | null {
  if (agentId === null) {
    return null;
  }
  if (!query.data) {
    return query.isError ? { kind: "error", message: query.error.message } : { kind: "loading" };
  }
  const agent = query.data.find((a) => a.id === agentId);
  return agent
    ? { kind: "ready", agent, agents: query.data }
    : { kind: "error", message: `Hath has no agent ${agentId}` };
}

/** How long a thread's pane takes to slide in, plus a beat, in ms: what the thread holds is drawn after it. */
const PANE_SLIDE_MS = Math.round(SLOW_S * 1000) + 40;

export interface ChatSidebarProps {
  className?: string;
}

/**
 * Conversation list + thread views. Live messages arrive via SSE; history is
 * loaded from durable Hath `GET /threads` and `GET /agents/:id/messages`.
 * Talk to Dadi is a composer onto POST /router.
 */
export function ChatSidebar({ className }: ChatSidebarProps) {
  const queryClient = useQueryClient();
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const chat = useSyncExternalStore(subscribeChat, getChatState, getChatState);
  const presences = useSyncExternalStore(subscribePresence, getPresence, getPresence);

  const [draftAttachments, setDraftAttachments] = useState<DraftAttachment[]>(
    [],
  );
  /** The path the box picker is open at (to link files into the draft), or null while it is closed. */
  const [pickerPath, setPickerPath] = useState<string | null>(null);
  /** An upload run is in flight: a second send waits for it instead of uploading the same files twice. */
  const uploadingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dockTextareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  /** The camera's modal is open, for a photo for whichever draft is showing. */
  const [cameraOpen, setCameraOpen] = useState(false);
  const stickToBottomRef = useRef(true);
  /** The reader has scrolled the thread themselves (wheel, keys, the scroll bar) since it opened: only that brings Newest. */
  const readerScrolledRef = useRef(false);
  /** Newest is taking the thread down: the smooth scroll's own frames do not unstick it. */
  const seekingNewestRef = useRef(false);
  /** When the reader last wheeled, touched, pressed or used a scroll key in the pane: a scroll soon after is theirs. */
  const readerInputAtRef = useRef(-Infinity);
  /** The Newest button shows: the reader scrolled more than a screen above the newest message. */
  const [showsNewest, setShowsNewest] = useState(false);
  /** The router dock is open as a composer. */
  const [dockOpen, setDockOpen] = useState(false);
  /** First history fetch outcome per open thread; the empty state waits on it. */
  const [threadLoad, setThreadLoad] = useState<{
    agentId: string;
    error: string | null;
  } | null>(null);
  /** Measured floating composer height; the thread pads by it so text clears it. */
  const [composerHeight, setComposerHeight] = useState(0);
  /** The open thread's pane has finished sliding in. */
  const [paneReady, setPaneReady] = useState(false);
  /** The agent whose details popover is open over the name pill. */
  const [details, setDetails] = useState<{ id: string; anchor: DOMRect } | null>(null);
  /** The open thread's search words; null while search is closed. */
  const [searchQuery, setSearchQuery] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const refreshThreadRef = useRef<(() => void) | null>(null);
  const pinnedTasksRef = useRef<ReadonlySet<string>>(new Set());

  const routing = isRouting();
  const rail = useRailWidth();

  const agentsQuery = useQuery({ ...agentsQueryOptions, enabled: connected });

  const tasksQuery = useQuery({
    queryKey: ["nas", "tasks"],
    queryFn: () => nas.listTasks(),
    enabled: connected,
    refetchInterval: (query) => tasksRefetchInterval(query.state.data),
  });

  useEffect(() => {
    if (connection === "disconnected") {
      clearLiveChat();
    }
  }, [connection]);

  const openAgentId =
    chat.open.kind === "agent" ? chat.open.agentId : null;
  const viewingThread = chat.open.kind === "agent";
  const threadMessages = openAgentId
    ? (chat.threads[openAgentId] ?? [])
    : [];

  useMarkRead(
    openAgentId,
    threadMessages,
    openAgentId ? chat.readSeq[openAgentId] : undefined,
    connected,
  );

  useEffect(() => {
    setPaneReady(false);
    if (openAgentId === null) {
      return undefined;
    }
    const timer = window.setTimeout(() => setPaneReady(true), PANE_SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [openAgentId]);

  const draftKey = openAgentId ?? DADI_DRAFT_KEY;
  const draftKeyRef = useRef(draftKey);
  const [draft, setDraftText] = useState(() => loadDraft(draftKey));
  const setDraft = (text: string) => {
    setDraftText(text);
    saveDraft(draftKeyRef.current, text);
  };
  useLayoutEffect(() => {
    if (draftKeyRef.current === draftKey) {
      return;
    }
    draftKeyRef.current = draftKey;
    setDraftText(loadDraft(draftKey));
    setDraftAttachments((prev) => {
      revokeDraftPreviews(prev);
      return [];
    });
  }, [draftKey]);

  /** The message each thread's draft answers, kept while the person moves between threads. */
  const [quotes, setQuotes] = useState<Record<string, ChatMessage>>({});
  const quoted = openAgentId === null ? null : (quotes[openAgentId] ?? null);
  const dropQuote = (agentId: string) =>
    setQuotes((prev) => {
      const { [agentId]: _dropped, ...rest } = prev;
      return rest;
    });
  useDismiss({ open: quoted !== null && viewingThread, onDismiss: () => openAgentId && dropQuote(openAgentId) });

  useEffect(() => {
    setSearchQuery(null);
  }, [openAgentId]);
  const searching = viewingThread && searchQuery !== null;
  const threadSearch = useThreadSearch(scrollRef, searching ? searchQuery : null);
  const openSearch = () => {
    setSearchQuery((query) => query ?? "");
    requestAnimationFrame(() => searchInputRef.current?.select());
  };
  useShortcut("mod+f", () => {
    if (viewingThread) {
      openSearch();
    }
  });

  const openPresence = openAgentId ? presences[openAgentId] : undefined;
  const busy = viewingThread && openPresence?.state === "working";

  const scrollToBottom = useEffectEvent((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }
    el.scrollTo({ top: el.scrollHeight, behavior });
  });

  useEffect(() => {
    stickToBottomRef.current = true;
    readerScrolledRef.current = false;
    seekingNewestRef.current = false;
    setShowsNewest(false);
    scrollToBottom("auto");
  }, [chat.open]);

  useEffect(() => {
    const mark = (event: Event) => {
      const el = scrollRef.current;
      if (el === null || !(event.target instanceof Node) || !el.contains(event.target)) {
        return;
      }
      if (event instanceof KeyboardEvent && !["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) {
        return;
      }
      readerScrolledRef.current = true;
      readerInputAtRef.current = performance.now();
      seekingNewestRef.current = false;
    };
    const events = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const name of events) window.addEventListener(name, mark, { capture: true, passive: true });
    return () => {
      for (const name of events) window.removeEventListener(name, mark, { capture: true });
    };
  }, []);

  const toNewest = () => {
    stickToBottomRef.current = true;
    seekingNewestRef.current = true;
    setShowsNewest(false);
    scrollToBottom(matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  };

  // The pane's own size changes (the composer grows, the activity pill shows) keep a following pane at its bottom; what the
  // thread itself grows by, the thread follows (see `thread/follow.ts`).
  useLayoutEffect(() => {
    if (!viewingThread || !stickToBottomRef.current) {
      return;
    }
    const el = scrollRef.current;
    if (!el) {
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [busy, viewingThread, composerHeight]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) {
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, TEXTAREA_MAX_PX)}px`;
  }, [draft, chat.open]);

  const draftAttachmentsRef = useRef(draftAttachments);
  draftAttachmentsRef.current = draftAttachments;
  useEffect(() => {
    return () => {
      revokeDraftPreviews(draftAttachmentsRef.current);
    };
  }, []);

  const thread = useThread(openAgentId ?? "", connected && openAgentId !== null);
  const refetchThreadRef = useRef(thread.refetch);
  refetchThreadRef.current = thread.refetch;
  const hydratedAgentRef = useRef<string | null>(null);

  /**
   * Keep the open thread fresh. SSE has no replay, so a dropped stream or tunnel flap would otherwise hide replies until the
   * thread is reopened: the newest page is read again on a slow interval and when the window regains focus or becomes visible.
   */
  useEffect(() => {
    if (!connected || !openAgentId) {
      return;
    }
    const load = () => refetchThreadRef.current();
    refreshThreadRef.current = load;
    const loadWhenVisible = () => {
      if (document.visibilityState === "visible") {
        load();
      }
    };
    const timer = setInterval(loadWhenVisible, THREAD_REFRESH_MS);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", loadWhenVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", loadWhenVisible);
      if (refreshThreadRef.current === load) {
        refreshThreadRef.current = null;
      }
    };
  }, [connected, openAgentId, chat.historyStatus]);

  /** The thread's messages come from the pages held (`useThread`), merged into the chat store beside the sends not yet confirmed; rows not seen before after the first read enter like live ones. */
  const { history, error: threadError } = thread;
  useEffect(() => {
    if (!openAgentId) {
      return;
    }
    if (history === undefined) {
      if (threadError !== null) {
        logLine("error", threadError.message, "thread_history_failed");
        setHistoryState("error", threadError.message);
        setThreadLoad({ agentId: openAgentId, error: threadError.message });
      }
      return;
    }
    const messages = history.items.flatMap((item) => (item.type === "message" ? [item.message] : []));
    hydrateThreadMessages(openAgentId, messages, { live: hydratedAgentRef.current === openAgentId });
    hydratedAgentRef.current = openAgentId;
    setThreadLoad({ agentId: openAgentId, error: null });
  }, [history, threadError, openAgentId]);

  /**
   * Keep the conversation list's previews current. The list only loads on connect and
   * otherwise follows SSE, which has no replay, so a dropped event left a stale preview
   * until reconnect. A failed refresh is logged and toasted, and the next one tries again.
   */
  useEffect(() => {
    if (!connected) {
      return;
    }
    const refresh = () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      hath
        .listThreads()
        .then(({ threads }) => mergeConversations(threads))
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          logLine("warn", message, "threads_refresh_failed");
          pushToast({
            key: "threads_refresh_failed",
            tone: "error",
            title: "Chat list refresh failed",
            body: message,
            target: failureTarget(err),
          });
        });
    };
    const timer = setInterval(refresh, LIST_REFRESH_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [connected]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }
    const distance = distanceFromBottom(el);
    stickToBottomRef.current = followsAfterScroll({ following: stickToBottomRef.current, distance, seekingNewest: seekingNewestRef.current, byReader: performance.now() - readerInputAtRef.current < READER_SCROLL_MS });
    if (distance <= FOLLOW_PX) {
      seekingNewestRef.current = false;
    }
    setShowsNewest((shown) => !seekingNewestRef.current && newestShows(shown, distance, el.clientHeight, readerScrolledRef.current));
  };

  const dismissKeyboard = () => {
    textareaRef.current?.blur();
  };

  const clearDraftAttachments = () => {
    setDraftAttachments((prev) => {
      revokeDraftPreviews(prev);
      return [];
    });
  };

  const reportUpload = (id: number, upload: DraftUpload) => {
    setDraftAttachments((prev) => prev.map((att) => (att.id === id ? { ...att, upload } : att)));
  };

  /**
   * Upload the staged files to the Inbox and answer the message text that links them above `typed`.
   * Files an earlier attempt already uploaded are not sent again. Null means nothing should be sent: an upload
   * failed (its chip holds the error and the draft stays) or another upload run is already going.
   */
  const textWithUploads = async (typed: string): Promise<string | null> => {
    if (draftAttachments.length === 0) {
      return typed.trim();
    }
    if (uploadingRef.current) {
      return null;
    }
    uploadingRef.current = true;
    try {
      const paths = await uploadDrafts(draftAttachments, new Date(), (folder, file) => nas.uploadFile(folder, file), reportUpload);
      return messageWithLinks(paths, typed);
    } catch (err: unknown) {
      if (err instanceof UploadFailed) {
        logLine("error", err.message, "upload_failed");
        return null;
      }
      throw err;
    } finally {
      uploadingRef.current = false;
    }
  };

  const sendThread = async (
    toId: string,
    content: string,
    existingTempSeq?: number,
  ) => {
    const trimmed = content.trim();
    if (!trimmed || !connected) {
      return;
    }

    let tempSeq: number;
    if (existingTempSeq !== undefined) {
      markPending(toId, existingTempSeq);
      tempSeq = existingTempSeq;
    } else {
      tempSeq = addOptimistic(toId, trimmed);
      if (draftKeyRef.current === toId) {
        setDraft("");
        clearDraftAttachments();
      } else {
        saveDraft(toId, "");
      }
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        const el = textareaRef.current;
        if (el) {
          el.style.height = "auto";
        }
      });
    }

    if (toId === openAgentId) {
      stickToBottomRef.current = true;
    }

    try {
      const res = await hath.postMessage({
        to_agent_id: toId,
        content: trimmed,
      });
      resolveOptimistic(toId, tempSeq, res.seq, res.created_at);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      markFailed(toId, tempSeq, message);
      logLine("error", message, "thread_send_failed");
      await reportSendFailure({ key: `thread_send_failed:${toId}`, text: trimmed, message, target: { kind: "chat", agentId: toId } });
    }
  };

  const wasBusyRef = useRef(false);
  useEffect(() => {
    if (busy) {
      wasBusyRef.current = true;
      return;
    }
    if (!wasBusyRef.current) {
      return;
    }
    wasBusyRef.current = false;
    refreshThreadRef.current?.();
  }, [busy]);

  const dismissFailed = (seq: number) => {
    if (openAgentId) {
      removeMessage(openAgentId, seq);
    }
  };

  const onPickFiles = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) {
      return;
    }
    const next = filesToDraftAttachments(files);
    setDraftAttachments((prev) => {
      const room = MAX_ATTACHMENTS - prev.length;
      if (room <= 0) {
        revokeDraftPreviews(next);
        return prev;
      }
      const keep = next.slice(0, room);
      revokeDraftPreviews(next.slice(room));
      return [...prev, ...keep];
    });
  };

  const linkFromBox = async () => {
    try {
      setPickerPath(await pickerStart(new Date(), (path) => nas.statFile(path)));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      logLine("error", message, "box_picker_failed");
      pushToast({ key: "box_picker_failed", tone: "error", title: "Couldn't open files", body: message, module: "system" });
    }
  };

  const insertPicked = (entries: NasFileEntry[]) => {
    const field = viewingThread ? textareaRef.current : dockTextareaRef.current;
    const { text, caret } = insertLinks(draft, field ? field.selectionStart : null, entries);
    setDraft(text);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(caret, caret);
    });
  };

  const removeDraftAttachment = (index: number) => {
    setDraftAttachments((prev) => {
      const target = prev[index];
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  /**
   * Hand a message to Dadi: it leaves the dock, the dock settles back to the bar, and the router
   * sends it on as you. Nothing reports where it went. A message that fails comes back to the dock
   * and a toast says it was copied. While any device has the router running (read live, not from the last render, so two quick sends cannot both pass) a send is refused and the draft stays.
   */
  const sendDadi = async (content: string) => {
    if ((!content.trim() && draftAttachments.length === 0) || !connected || isRouting()) {
      return;
    }
    const savedDraft = draft;
    let trimmed = content.trim();
    setLocalSend(true);
    try {
      const linked = await textWithUploads(content);
      if (linked === null) {
        return;
      }
      trimmed = linked;
      setDraft("");
      setDockOpen(false);
      const res = await hath.postRouter({ content: trimmed });
      clearDraftAttachments();
      void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
      for (const sent of res.messages) {
        ingestLiveMessage(sent.to_agent_id, {
          seq: sent.seq,
          from_user: true,
          content: sent.content,
          at: sent.created_at,
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      saveDraft(DADI_DRAFT_KEY, savedDraft);
      if (draftKeyRef.current === DADI_DRAFT_KEY) {
        setDraftText(savedDraft);
        setDockOpen(true);
      }
      logLine("error", message, "dadi_send_failed");
      await reportSendFailure({ key: "dadi_send_failed", text: trimmed, message, target: { kind: "router" } });
    } finally {
      setLocalSend(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!viewingThread || !openAgentId || !connected || (!draft.trim() && draftAttachments.length === 0)) {
      return;
    }
    const text = await textWithUploads(withQuote(quoted === null ? null : quoted.content, draft));
    if (text !== null) {
      dropQuote(openAgentId);
      await sendThread(openAgentId, text);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void onSubmit(e as unknown as FormEvent);
    }
  };

  const backToList = () => {
    openList();
    clearDraftAttachments();
  };

  const placeholder = !connected ? "Connect to message agent" : "Message agent";

  const canSubmit =
    connected &&
    (draft.trim().length > 0 || draftAttachments.length > 0) &&
    !draftAttachments.some((att) => att.upload.state === "uploading");
  const composerPad = composerHeight + COMPOSER_GAP;


  // The block the live pill carries: the one running, or, while the agent waits, the block it ended with (the newest thing in its thread),
  // so working and waiting are one pill with one body; the thread draws that block only once the pill lets it go.
  const newestItem = history?.items[history.items.length - 1];
  const runningBlock =
    history?.items.find((item): item is WorkBlock => item.type === "work" && item.running) ??
    (openPresence?.state === "waiting" && newestItem?.type === "work" ? newestItem : null);
  const liveAt = runningBlock === null ? -1 : (history?.items.findIndex((item) => item === runningBlock) ?? -1);
  const above = liveAt > 0 ? history?.items[liveAt - 1] : undefined;
  const liveAfterUser = above?.type === "message" && above.message.from_agent_id === null;
  const openAgentView = resolveOpenAgent(openAgentId, agentsQuery);
  const openAgentRecord = openAgentView?.kind === "ready" ? openAgentView.agent : undefined;
  const picked =
    openAgentRecord && tasksQuery.data !== undefined
      ? pickLiveTasks(openAgentRecord.sessions, tasksQuery.data, pinnedTasksRef.current)
      : { browser: null, terminal: null };
  pinnedTasksRef.current = new Set([picked.browser?.task, picked.terminal?.task].filter((task) => task !== undefined));
  const liveBrowser = useLingering(picked.browser, PIN_LINGER_MS, openAgentId);
  const liveTerminal = useLingering(picked.terminal, PIN_LINGER_MS, openAgentId);

  const icons = Object.fromEntries((agentsQuery.data ?? []).map((agent) => [agent.id, agent.icon]));
  const showComposer = openAgentView?.kind === "ready" && openAgentView.agent.active;

  const dockRequests = useSyncExternalStore(subscribeDock, getDockRequests, getDockRequests);
  const seenDockRequests = useRef(dockRequests);
  useEffect(() => {
    if (dockRequests === seenDockRequests.current) {
      return;
    }
    seenDockRequests.current = dockRequests;
    openList();
    setDraftText(loadDraft(DADI_DRAFT_KEY));
    setDockOpen(true);
  }, [dockRequests]);

  const replyRequests = useSyncExternalStore(subscribeReply, getReplyRequests, getReplyRequests);
  const seenReplyRequests = useRef(replyRequests);
  useEffect(() => {
    if (replyRequests === seenReplyRequests.current) {
      return;
    }
    seenReplyRequests.current = replyRequests;
    if (openAgentId === null) {
      return;
    }
    const request = getReplyRequest();
    if (request.message !== null) {
      setQuotes((prev) => ({ ...prev, [openAgentId]: request.message! }));
    } else {
      const held = loadDraft(openAgentId);
      setDraft(`${request.text}${held === "" ? "" : `\n${held}`}`);
    }
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [replyRequests, openAgentId]);

  const pickFiles = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.onchange = () => void onPickFiles(input.files);
    input.click();
  };

  return (
    <aside
      className={`rail ${className ?? ""}`}
      style={{ width: rail.width, height: "100%" }}
      data-agent-id={openAgentId ?? undefined}
    >
      <AnimatePresence initial={false} mode="popLayout">
      {viewingThread ? (
        <motion.div key="thread" className="absolute inset-0 flex flex-col" {...sheetMotion("right")}>
          <ThreadHeader
            onBack={backToList}
            title={openAgentRecord ? openAgentRecord.name : null}
            icon={openAgentRecord?.icon}
            error={openAgentView?.kind === "error" ? openAgentView.message : null}
            onOpenDetails={openAgentId === null ? undefined : (anchor) => setDetails({ id: openAgentId, anchor })}
            onSearch={openAgentRecord ? () => (searching ? setSearchQuery(null) : openSearch()) : undefined}
            searching={searching}
            searchField={
              searching ? <ThreadSearchBar query={searchQuery} onQuery={setSearchQuery} search={threadSearch} onClose={() => setSearchQuery(null)} inputRef={searchInputRef} /> : null
            }
          />
          <div className="relative flex min-h-0 flex-1 flex-col">
            <HostPin agentId={openAgentId} browser={liveBrowser} terminal={liveTerminal} top={THREAD_HEADER_PX} />
            <div className="relative min-h-0 flex-1">
              <AnimatePresence initial={false}>
                {openAgentView?.kind === "error" ? (
                  <motion.div key="error" {...FADE} className="absolute inset-0 flex items-center justify-center px-6" style={{ paddingBottom: composerPad }}>
                    <StateView kind="error" title="Couldn’t load this agent" detail={openAgentView.message} onRetry={() => void agentsQuery.refetch()} />
                  </motion.div>
                ) : null}
                {openAgentView?.kind === "loading" ? (
                  <ThreadSkeleton key="loading" label="Loading this agent" bottomPad={composerPad + 16} />
                ) : null}
              </AnimatePresence>
              {openAgentId && openAgentRecord ? (
                <ThreadView
                  scrollRef={scrollRef}
                  onScroll={onScroll}
                  onDismissKeyboard={dismissKeyboard}
                  composerPad={composerPad}
                  headerPad={THREAD_HEADER_PX}
                  messages={threadMessages}
                  work={thread}
                  liveBlockId={runningBlock?.id ?? null}
                  stickRef={stickToBottomRef}
                  onRetry={(msg) => {
                    void sendThread(openAgentId, msg.content, msg.seq);
                  }}
                  onDismiss={dismissFailed}
                  agentName={openAgentRecord.name}
                  agent={openAgentRecord}
                  load={threadLoad?.agentId === openAgentId ? threadLoad : null}
                  ready={paneReady}
                  onSuggest={(text) => {
                    setDraft(text);
                    requestAnimationFrame(() => {
                      textareaRef.current?.focus();
                    });
                  }}
                />
              ) : null}
            </div>
          </div>
          <AnimatePresence initial={false}>
            {showComposer ? (
              <Composer
                key="composer"
                connected={connected}
                draft={draft}
                setDraft={setDraft}
                placeholder={placeholder}
                canSubmit={canSubmit}
                working={busy}
                quote={quoted === null ? null : { author: quoted.from_user ? "You" : openAgentRecord?.name ?? "", text: quoteText(quoted.content) }}
                onDropQuote={() => dropQuote(openAgentId ?? "")}
                above={<ThreadFloat state={openPresence?.state} presence={openPresence} agentId={openAgentId ?? ""} block={runningBlock} afterUser={liveAfterUser} showsNewest={showsNewest && !searching} onNewest={toNewest} />}
                fieldMaxPx={TEXTAREA_MAX_PX}
                textareaRef={textareaRef}
                fileInputRef={fileInputRef}
                onCamera={() => setCameraOpen(true)}
                attachments={draftAttachments}
                onRemoveAttachment={removeDraftAttachment}
                onPickFiles={onPickFiles}
                onLinkFromBox={() => void linkFromBox()}
                onSubmit={onSubmit}
                onKeyDown={onKeyDown}
                onHeight={setComposerHeight}
              />
            ) : null}
          </AnimatePresence>
        </motion.div>
      ) : (
        <motion.div key="list" className="absolute inset-0 flex flex-col" {...sheetMotion("left")}>
          <ConversationList
            conversations={chat.conversations}
            selectedAgentId={null}
            historyStatus={chat.historyStatus}
            historyError={chat.historyError}
            onRetry={() => void hydrateHistory()}
            presences={presences}
            icons={icons}
            unread={chat.unread}
            offline={!connected}
            wide={rail.width >= WIDE_ROW_PX}
            now={Date.now()}
            onOpenAgent={openAgent}
            onShowDetails={(id, anchor) => setDetails({ id, anchor })}
            onDismissKeyboard={dismissKeyboard}
          />
          <Dock
            open={dockOpen}
            routing={routing}
            offline={!connected}
            draft={draft}
            onDraft={setDraft}
            attachments={draftAttachments}
            onRemoveAttachment={removeDraftAttachment}
            onPickFiles={onPickFiles}
            onUpload={pickFiles}
            onCamera={() => setCameraOpen(true)}
            onLinkFromBox={() => void linkFromBox()}
            onOpen={() => setDockOpen(true)}
            onClose={() => setDockOpen(false)}
            onSend={() => void sendDadi(draft)}
            textareaRef={dockTextareaRef}
          />
        </motion.div>
      )}
      </AnimatePresence>
      <AgentPopover agentId={details === null ? null : details.id} anchor={details === null ? null : details.anchor} onSelect={(id) => setDetails((current) => (current === null ? null : { id, anchor: current.anchor }))} onClose={() => setDetails(null)} />
      <Splitter split={rail} label="Resize conversation list" />
      <FileModal path={pickerPath} onPick={insertPicked} onClose={() => setPickerPath(null)} />
      <CameraModal open={cameraOpen} onUse={(photo) => onPickFiles([photo])} onClose={() => setCameraOpen(false)} />

    </aside>
  );
}

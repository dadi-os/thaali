import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { BOX_HOME, baseName, parentPath } from "../../../shared/lib/content/fileLink";
import { useDismiss } from "../../../shared/interaction/dismiss";
import { SHEET } from "../../../shared/motion";
import { Button, ButtonGroup } from "../../../shared/ui/Button";
import { TextField } from "../../../shared/ui/Field";
import { Icon } from "../../../shared/ui/Icon";
import { Truncate } from "../../../shared/ui/Truncate";
import type { NasFileEntry, NasWebFileChooserPayload, NasWebPrompt } from "../../../types/nas";
import { dismissAnswer, type AnswerState } from "./promptAnswer";
import { usePromptAnswer } from "./usePromptAnswer";

/** The width of a prompt's sheet, narrower than the page so it reads as the page asking. */
const WIDTH = 400;

/**
 * Where a page's question is asked: a sheet hanging from the top of the page, just under its toolbar, centred, with the page
 * still in view below and no scrim. It drops down from the toolbar and goes back up it. It takes the keyboard as it opens (its
 * own autofocus first) and gives it back as it goes; Escape answers it the way that refuses, through the dismiss stack, unless
 * a reply is in flight. Every prompt is answerable from the keyboard: its fields, Enter for the default, Escape for the refusal.
 */
function PageSheet({ title, subtitle, mark, children, footer, width = WIDTH, locked = false, onClose }: { title: string; subtitle?: string; mark?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number; locked?: boolean; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useDismiss({ open: !locked, onDismiss: onClose, surface: panel });
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      if (panel.current !== null && !panel.current.contains(document.activeElement)) {
        panel.current.focus({ preventScroll: true });
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      if (opener?.isConnected === true && (document.activeElement === null || document.activeElement === document.body)) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center px-4">
      <motion.div
        ref={panel}
        role="dialog"
        aria-label={title}
        tabIndex={-1}
        {...SHEET}
        className="page-sheet pointer-events-auto flex flex-col gap-3.5 outline-none"
        style={{ width, maxWidth: "100%" }}
      >
        <div className="flex items-start gap-3">
          {mark === undefined ? null : <span className="mt-0.5 flex flex-none text-ink-muted">{mark}</span>}
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] font-semibold">{title}</span>
            {subtitle ? <Truncate text={subtitle} className="min-w-0 text-[13px] text-ink-muted" /> : null}
          </div>
        </div>
        {children}
        {footer ? <div className="flex items-center gap-2">{footer}</div> : null}
      </motion.div>
    </div>
  );
}

/** What every prompt's body shares: the reason the last reply failed, kept on the dialog. */
function Failure({ state }: { state: AnswerState }) {
  return state.phase === "failed" ? (
    <span role="alert" data-selectable className="text-[13px] leading-[18px] text-error [overflow-wrap:anywhere]">
      {state.message}
    </span>
  ) : null;
}

/** The origin a prompt is from, in the page's own words, so a prompt never reads as the app's. */
function From({ origin }: { origin: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-muted">
      <Icon name="globe" size={13} />
      <Truncate text={origin} />
    </span>
  );
}

/** A page's own text: kept as it came, wrapping anywhere, selectable. */
function PageText({ children }: { children: ReactNode }) {
  return (
    <p data-selectable className="max-h-48 overflow-auto text-[14px] leading-[21px] whitespace-pre-wrap text-ink [overflow-wrap:anywhere] scroll">
      {children}
    </p>
  );
}

function DialogPrompt({ tab, prompt, payload }: { tab: string; prompt: Extract<NasWebPrompt, { kind: "dialog" }>; payload: Extract<NasWebPrompt, { kind: "dialog" }>["payload"] }) {
  const { state, answer } = usePromptAnswer(tab, prompt);
  const [text, setText] = useState(payload.default ?? "");
  const sending = state.phase === "sending";
  const title = payload.type === "alert" ? "The page says" : "The page asks";
  return (
    <PageSheet onClose={() => void answer(dismissAnswer("dialog", payload.type))} title={title} locked={sending}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void answer(payload.type === "prompt" ? { accept: true, text } : { accept: true });
        }}
      >
        <PageText>{payload.message}</PageText>
        {payload.type === "prompt" ? <TextField aria-label="Your answer" value={text} onChange={setText} autoFocus data-selectable disabled={sending} /> : null}
        <Failure state={state} />
        <ButtonGroup justify="flex-end">
          {payload.type === "alert" ? null : (
            <Button tone="quiet" size="lg" disabled={sending} onClick={() => void answer({ accept: false })}>
              Cancel
            </Button>
          )}
          <Button type="submit" tone="fill" size="lg" disabled={sending} autoFocus={payload.type !== "prompt"}>
            OK
          </Button>
        </ButtonGroup>
      </form>
    </PageSheet>
  );
}

function BeforeUnloadPrompt({ tab, prompt, message }: { tab: string; prompt: NasWebPrompt; message: string }) {
  const { state, answer } = usePromptAnswer(tab, prompt);
  const sending = state.phase === "sending";
  return (
    <PageSheet
      onClose={() => void answer({ accept: false })}
      title="Leave this page?"
      subtitle="Changes you made may not be saved"
      mark={<Icon name="alert" size={18} />}
      locked={sending}
      footer={
        <ButtonGroup justify="flex-end">
          <Button tone="fill" size="lg" disabled={sending} autoFocus onClick={() => void answer({ accept: false })}>
            Stay
          </Button>
          <Button tone="danger" size="lg" disabled={sending} onClick={() => void answer({ accept: true })}>
            Leave this page
          </Button>
        </ButtonGroup>
      }
    >
      <div className="flex flex-col gap-3">
        {message === "" || message === "Changes you made may not be saved." ? null : <PageText>{message}</PageText>}
        <Failure state={state} />
      </div>
    </PageSheet>
  );
}

function AuthPrompt({ tab, prompt, payload }: { tab: string; prompt: Extract<NasWebPrompt, { kind: "auth" }>; payload: Extract<NasWebPrompt, { kind: "auth" }>["payload"] }) {
  const { state, answer } = usePromptAnswer(tab, prompt);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const sending = state.phase === "sending";
  return (
    <PageSheet onClose={() => void answer({ cancel: true })} title="Sign in" subtitle={payload.proxy ? "The proxy asks for a password" : undefined} locked={sending}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void answer({ username, password });
        }}
      >
        <div className="flex flex-col gap-1">
          <From origin={payload.origin} />
          {payload.realm === "" ? null : (
            <span className="text-[13px] text-ink-muted" data-selectable>
              {payload.realm}
            </span>
          )}
        </div>
        <TextField label="Username" value={username} onChange={setUsername} autoFocus autoComplete="off" data-selectable disabled={sending} />
        <TextField label="Password" type="password" value={password} onChange={setPassword} autoComplete="off" disabled={sending} />
        <Failure state={state} />
        <ButtonGroup justify="flex-end">
          <Button tone="quiet" size="lg" disabled={sending} onClick={() => void answer({ cancel: true })}>
            Cancel
          </Button>
          <Button type="submit" tone="fill" size="lg" disabled={sending || username === ""}>
            Sign in
          </Button>
        </ButtonGroup>
      </form>
    </PageSheet>
  );
}

/** Whether a box file matches the chooser's `accept` list: extensions (`.pdf`), a type (`image/png`) or a family (`image/*`); an empty list takes everything. */
export function acceptsFile(entry: Pick<NasFileEntry, "name" | "media_type">, accept: readonly string[]): boolean {
  if (accept.length === 0) {
    return true;
  }
  const name = entry.name.toLowerCase();
  return accept.some((rule) => {
    const wanted = rule.trim().toLowerCase();
    if (wanted.startsWith(".")) {
      return name.endsWith(wanted);
    }
    return wanted.endsWith("/*") ? entry.media_type.toLowerCase().startsWith(wanted.slice(0, -1)) : entry.media_type.toLowerCase() === wanted;
  });
}

const START_FOLDER = `${BOX_HOME}/Inbox`;

function FileChooserPrompt({ tab, prompt, payload }: { tab: string; prompt: Extract<NasWebPrompt, { kind: "file_chooser" }>; payload: NasWebFileChooserPayload }) {
  const { state, answer } = usePromptAnswer(tab, prompt);
  const [folder, setFolder] = useState(START_FOLDER);
  const [chosen, setChosen] = useState<string[]>([]);
  const list = useQuery({ queryKey: ["nas", "files", "list", folder], queryFn: () => nas.listFiles(folder) });
  const sending = state.phase === "sending";
  const toggle = (path: string) => setChosen((held) => (held.includes(path) ? held.filter((other) => other !== path) : payload.multiple ? [...held, path] : [path]));
  const entries = list.data?.entries ?? [];
  return (
    <PageSheet
      onClose={() => void answer({ cancel: true })}
      title="Choose files"
      subtitle={payload.accept.length === 0 ? "From the box" : `From the box · ${payload.accept.join(", ")}`}
      width={440}
      locked={sending}
      footer={
        <ButtonGroup justify="flex-end">
          <Button tone="quiet" size="lg" disabled={sending} onClick={() => void answer({ cancel: true })}>
            Cancel
          </Button>
          <Button tone="fill" size="lg" disabled={sending || chosen.length === 0} onClick={() => void answer({ paths: chosen })}>
            {chosen.length > 1 ? `Attach ${chosen.length} files` : "Attach"}
          </Button>
        </ButtonGroup>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex h-8 items-center gap-2 text-[13px] text-ink-muted">
          <Button tone="quiet" size="sm" icon="back" disabled={folder === START_FOLDER} onClick={() => setFolder(parentPath(folder))}>
            Up
          </Button>
          <Truncate text={folder.startsWith(`${BOX_HOME}/`) ? folder.slice(BOX_HOME.length + 1).split("/").join(" / ") : "Home"} />
        </div>
        <div role="listbox" aria-label="Files" aria-multiselectable={payload.multiple} className="scroll flex h-56 flex-col overflow-y-auto">
          {list.isPending ? <span className="p-3 text-[13px] text-ink-muted">Loading</span> : null}
          {list.isError ? <span className="p-3 text-[13px] text-error">The folder could not be read</span> : null}
          {list.data !== undefined && entries.length === 0 ? <span className="p-3 text-[13px] text-ink-muted">This folder is empty</span> : null}
          {entries.map((entry) => {
            const isFolder = entry.kind === "folder";
            const fits = isFolder || acceptsFile(entry, payload.accept);
            const on = chosen.includes(entry.path);
            return (
              <button
                key={entry.path}
                type="button"
                role="option"
                aria-selected={on}
                disabled={!fits}
                data-nav=""
                onClick={() => (isFolder ? setFolder(entry.path) : toggle(entry.path))}
                className={`web-row ui-trans ui-hover-fill outline-none ${on ? "hl-on" : ""} ${fits ? "" : "opacity-40"}`}
              >
                <Icon name={isFolder ? "folder" : on ? "check" : "doc"} size={16} style={{ color: on ? "var(--sage-text)" : "var(--ink-muted)" }} />
                <Truncate text={baseName(entry.path)} className="min-w-0 flex-1 text-[14px] text-ink" />
              </button>
            );
          })}
        </div>
        <Failure state={state} />
      </div>
    </PageSheet>
  );
}

function PasskeyPrompt({ tab, prompt, payload }: { tab: string; prompt: Extract<NasWebPrompt, { kind: "passkey" }>; payload: Extract<NasWebPrompt, { kind: "passkey" }>["payload"] }) {
  const { state, answer } = usePromptAnswer(tab, prompt);
  const [chosen, setChosen] = useState(payload.candidates[0]?.item ?? null);
  const sending = state.phase === "sending";
  const creating = payload.op === "create";
  const use = async () => {
    if (chosen === null) {
      return;
    }
    await answer({ action: "use", item: chosen });
  };
  return (
    <PageSheet
      onClose={() => void answer({ action: "cancel" })}
      title={creating ? "Create a passkey?" : "Sign in with a passkey"}
      subtitle={payload.rp_id}
      mark={<Icon name="key" size={18} />}
      locked={sending}
      footer={
        <ButtonGroup justify="flex-end">
          <Button tone="quiet" size="lg" disabled={sending} onClick={() => void answer({ action: creating ? "cancel" : "password" })}>
            {creating ? "Not now" : "Use a password"}
          </Button>
          {creating ? null : (
            <Button tone="fill" size="lg" icon="key" disabled={sending || chosen === null} autoFocus onClick={() => void use()}>
              Use passkey
            </Button>
          )}
        </ButtonGroup>
      }
    >
      <div className="flex flex-col gap-3">
        <From origin={payload.origin} />
        {creating ? (
          <p className="text-[14px] leading-[21px] text-ink-muted">Chaavi cannot save passkeys yet, so the page is told no and offers another way to sign in.</p>
        ) : payload.candidates.length === 0 ? (
          <p className="text-[14px] leading-[21px] text-ink-muted">Chaavi holds no passkey for this site.</p>
        ) : (
          <div role="radiogroup" aria-label="Passkey" className="flex flex-col">
            {payload.candidates.map((candidate) => (
              <button key={candidate.item} type="button" role="radio" aria-checked={candidate.item === chosen} data-nav="" onClick={() => setChosen(candidate.item)} className={`web-row ui-trans ui-hover-fill outline-none ${candidate.item === chosen ? "hl-on" : ""}`}>
                <Icon name={candidate.item === chosen ? "check" : "user"} size={16} style={{ color: "var(--ink-muted)" }} />
                <Truncate text={candidate.username} className="min-w-0 flex-1 text-[14px] text-ink" />
                <span className="flex-none text-[12px] text-ink-muted">{new Date(candidate.created).toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span>
              </button>
            ))}
          </div>
        )}
        <Failure state={state} />
      </div>
    </PageSheet>
  );
}

/**
 * The prompt a tab is waiting on, asked by Thaali in a sheet under the page's toolbar ({@link PageSheet}): a JavaScript dialog, "Leave this page?", a sign-in, a
 * file chooser or a passkey. The page stays visible beneath and takes no input; Escape answers it the way that refuses (stay, cancel), through the dismiss stack, so
 * a menu opened over it closes first. A reply that fails stays on the sheet with its reason.
 */
export function PromptSurface({ tab, prompt }: { tab: string; prompt: NasWebPrompt }) {
  switch (prompt.kind) {
    case "dialog":
      return <DialogPrompt key={prompt.id} tab={tab} prompt={prompt} payload={prompt.payload} />;
    case "beforeunload":
      return <BeforeUnloadPrompt key={prompt.id} tab={tab} prompt={prompt} message={prompt.payload.message} />;
    case "auth":
      return <AuthPrompt key={prompt.id} tab={tab} prompt={prompt} payload={prompt.payload} />;
    case "file_chooser":
      return <FileChooserPrompt key={prompt.id} tab={tab} prompt={prompt} payload={prompt.payload} />;
    case "passkey":
      return <PasskeyPrompt key={prompt.id} tab={tab} prompt={prompt} payload={prompt.payload} />;
  }
}

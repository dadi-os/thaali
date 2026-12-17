import { terminalCapture } from "../fixtures/nas";
import { nasTasks } from "../fixtures/tasks";
import { PreviewModal } from "../../shared/overlay/PreviewModal";
import { taskFooter, taskHead, TakeoverTerminal } from "../../features/agents/takeover/parts";
import { CASES } from "./cases";

/** The terminal takeover modal's cases: watching and in control, and the window at 960 and 1920. (A browser run has no modal: its tab opens in the page region.) */

const noop = () => undefined;
const TERMINAL = "task/terminal/c5728f";

type TakeoverCase = {
  task: string;
  /** Ankur has taken over: the header says he is in control and the pane is ringed. */
  driving?: boolean;
  width?: number;
  height?: number;
};

/** The takeover modal for a fixture task, over a window of `width` x `height`, with a stand-in for the live pane. */
function takeover({ task, driving = false, width = 1440, height = 900 }: TakeoverCase) {
  const nas = nasTasks("normal").find((candidate) => candidate.task === task);
  if (nas === undefined) {
    throw new Error(`no fixture task ${task}`);
  }
  const state = driving ? "in-control" : "watching";
  const info = { task, kind: "terminal" as const, owner: nas.owner, purpose: nas.purpose, status: nas.status, resource: nas.resource };
  return (
    <div style={{ position: "relative", width, height }}>
      <PreviewModal
        scoped
        open
        onClose={noop}
        label={`Terminal ${nas.id}`}
        {...taskHead(info, { state, onTakeover: noop, onReturn: noop, onMenu: noop })}
        footer={taskFooter(nas.resource, state)}
      >
        <TakeoverTerminal controlling={driving}>
          <pre style={{ margin: 0, padding: 16, flex: 1 }}>{terminalCapture().output}</pre>
        </TakeoverTerminal>
      </PreviewModal>
    </div>
  );
}

CASES["takeover.terminal.watch"] = () => takeover({ task: TERMINAL });
CASES["takeover.terminal.drive"] = () => takeover({ task: TERMINAL, driving: true });
CASES["takeover.terminal.drive.1920"] = () => takeover({ task: TERMINAL, driving: true, width: 1920, height: 1080 });

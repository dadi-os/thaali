import { ThreadFloat } from "../../features/chat/ThreadFloat";
import { ConversationRow } from "../../shared/components/Thread/ConversationRow";
import { ThreadHeader } from "../../shared/components/Thread/ThreadHeader";
import { CASES } from "./cases";

const ROW_NAMES = ["career-manager", "networking-specialist", "resume-specialist", "finance-specialist", "health-specialist", "coding-manager", "browser-manager", "schedule-specialist"];

/** Eight rail rows on the rail's ground, one selected: the agent's name is its only identity. */
CASES["agent.rows"] = () => (
  <div className="rail" style={{ width: 340, padding: 8, borderRadius: 20, background: "var(--rail-ground)" }}>
    {ROW_NAMES.map((name, i) => (
      <ConversationRow
        key={name}
        conversation={{ agent_id: name, agent_name: name, last_message: "Done: the weekly summary is in your inbox.", last_at: new Date(Date.now() - i * 3_600_000).toISOString(), from_user: i % 3 === 0 }}
        selected={i === 3}
        wide={false}
        now={Date.now()}
        onOpen={() => undefined}
        onShowDetails={() => undefined}
        actions={{ unread: 0, stoppable: false, onOpenInHath: () => undefined, onStop: () => undefined }}
      />
    ))}
  </div>
);

const header = (title: string, width: number) => () => (
  <div style={{ position: "relative", width, height: 80 }}>
    <ThreadHeader onBack={() => undefined} title={title} onOpenDetails={() => undefined} />
  </div>
);
CASES["thread.header.working"] = header("finance-specialist", 360);
CASES["thread.header.idle"] = header("health-specialist", 360);
CASES["thread.header.narrow"] = header("finance-specialist", 260);

const PILL_PRESENCE = { state: "working" as const, activity: "Reading gradescope.com", waiting_on: [], since: new Date().toISOString() };
const pill = (browser: boolean, terminal: boolean) => () => (
  <div style={{ width: 360, padding: "24px 0 8px" }}>
    <ThreadFloat state="working" presence={PILL_PRESENCE} agentId="finance-specialist" block={null} tools={{ browser, terminal }} showsNewest={false} onNewest={() => undefined} />
  </div>
);
CASES["thread.pill.tools.none"] = pill(false, false);
CASES["thread.pill.tools.browser"] = pill(true, false);
CASES["thread.pill.tools.terminal"] = pill(false, true);
CASES["thread.pill.tools.both"] = pill(true, true);

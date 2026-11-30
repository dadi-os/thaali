import { ThreadHeader } from "../../shared/components/Thread/ThreadHeader";
import { AGENT_ICON_KEYS } from "../../shared/lib/agentIcon/catalogue";
import { AGENT_ICON_GLYPHS } from "../../shared/lib/agentIcon/glyphs";
import { AgentAvatar } from "../../shared/ui/AgentAvatar";
import { Icon } from "../../shared/ui/Icon";
import { CASES } from "./cases";

/** The agent avatar's cases: every catalogue icon bare at 16 px and in its tile at 24, 32, 40 and 56, and the thread header. */

CASES["agent.icons.sheet"] = () => (
  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "12px 16px", width: 1000, padding: 16, color: "var(--ink)" }}>
    {AGENT_ICON_KEYS.map((key) => (
      <div key={key} style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <Icon name={AGENT_ICON_GLYPHS[key]} size={16} />
        {([24, 32, 40, 56] as const).map((size) => (
          <AgentAvatar key={size} name={key} icon={key} size={size} />
        ))}
        <span title={key} style={{ fontSize: 11, color: "var(--ink-muted)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{key}</span>
      </div>
    ))}
  </div>
);

CASES["agent.avatar.hues"] = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
    {[24, 32, 40, 56].map((size) => (
      <div key={size} style={{ display: "flex", gap: 10 }}>
        {["career-manager", "networking-specialist", "resume-specialist", "recruiter-specialist", "project-manager", "coding-manager", "browser-manager", "education-specialist", "schedule-specialist", "health-specialist", "efficiency-specialist", "finance-specialist"].map((name, i) => (
          <AgentAvatar key={name} name={name} icon={AGENT_ICON_KEYS[(i * 7) % AGENT_ICON_KEYS.length]!} size={size as 24 | 32 | 40 | 56} />
        ))}
      </div>
    ))}
  </div>
);

const header = (title: string, icon: string, width: number) => () => (
  <div style={{ position: "relative", width, height: 80 }}>
    <ThreadHeader onBack={() => undefined} title={title} icon={icon} onOpenDetails={() => undefined} />
  </div>
);
CASES["thread.header.working"] = header("finance-specialist", "wallet", 360);
CASES["thread.header.idle"] = header("health-specialist", "heart-pulse", 360);
CASES["thread.header.narrow"] = header("finance-specialist", "wallet", 260);

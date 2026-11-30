import { ConversationRow } from "../../shared/components/Thread/ConversationRow";
import { ThreadHeader } from "../../shared/components/Thread/ThreadHeader";
import { FieldBloom } from "../../shared/layout/FieldBloom";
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
          <AgentAvatar key={size} icon={key} size={size} />
        ))}
        <span title={key} style={{ fontSize: 11, color: "var(--ink-muted)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{key}</span>
      </div>
    ))}
  </div>
);

const ORB_NAMES = ["career-manager", "networking-specialist", "resume-specialist", "finance-specialist", "health-specialist", "coding-manager", "browser-manager", "schedule-specialist"];
const ORB_ICONS = ["briefcase", "handshake", "document", "wallet", "heart-pulse", "code", "globe", "calendar"];

/** The glass orb on the bloom at every size, and eight rail rows on the rail's ground with one selected and some unread. */
CASES["agent.avatar.glass"] = () => (
  <div style={{ display: "flex", gap: 24, padding: 16 }}>
    <div style={{ position: "relative", width: 420, padding: 20, borderRadius: 20, overflow: "hidden", display: "flex", flexDirection: "column", gap: 14 }}>
      <FieldBloom />
      {([24, 32, 40, 56] as const).map((size) => (
        <div key={size} style={{ position: "relative", display: "flex", gap: 10 }}>
          {ORB_ICONS.map((icon) => (
            <AgentAvatar key={icon} icon={icon} size={size} />
          ))}
        </div>
      ))}
    </div>
    <div className="rail" style={{ width: 340, padding: 8, borderRadius: 20, background: "var(--rail-ground)" }}>
      {ORB_NAMES.map((name, i) => (
        <ConversationRow
          key={name}
          conversation={{ agent_id: name, agent_name: name, last_message: "Done: the weekly summary is in your inbox.", last_at: new Date(Date.now() - i * 3_600_000).toISOString(), from_user: i % 3 === 0 }}
          unread={i === 1 ? 3 : i === 4 ? 12 : 0}
          working={i === 2}
          icon={ORB_ICONS[i]}
          quiet={null}
          selected={i === 3}
          wide={false}
          now={Date.now()}
          onOpen={() => undefined}
          onOpenInHath={() => undefined}
        />
      ))}
    </div>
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

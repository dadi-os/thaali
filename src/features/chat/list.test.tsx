// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Conversation } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";
import { ConversationList } from "./list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const conv = (id: string, lastAt: string): Conversation => ({ agent_id: id, agent_name: id, last_message: `from ${id}`, last_at: lastAt, from_user: false });
const CONVERSATIONS = [conv("older", "2026-11-27T10:00:00.000Z"), conv("today", "2026-11-30T19:00:00.000Z"), conv("yesterday", "2026-11-29T12:00:00.000Z"), conv("worker", "2026-11-30T18:00:00.000Z")];

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(presences: PresenceMap) {
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ConversationList
            conversations={CONVERSATIONS}
            selectedAgentId={null}
            historyStatus="ready"
            historyError={null}
            onRetry={() => {}}
            presences={presences}
            icons={{}}
            unread={{}}
            offline={false}
            wide={false}
            now={NOW}
            onOpenAgent={() => {}}
            onShowDetails={() => {}}
            onDismissKeyboard={() => {}}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
}

const headings = () => [...host.querySelectorAll(".ui-label")].map((el) => el.textContent);
const rows = () => [...host.querySelectorAll(".rail-row")].map((el) => el.textContent?.match(/^(older|today|yesterday|worker)/)?.[1]);

describe("ConversationList", () => {
  it("lists everyone newest first under one Idle heading below Now, with no Now or day headings", () => {
    render({ worker: { state: "working", activity: null, waiting_on: [], standing: null, since: null } });
    expect(host.querySelectorAll(".now-tile")).toHaveLength(1);
    expect(headings()).toEqual(["Idle", "3"]);
    expect(rows()).toEqual(["today", "yesterday", "older"]);
  });

  it("has no heading at all while nobody is live", () => {
    render({});
    expect(host.querySelectorAll(".now-tile")).toHaveLength(0);
    expect(headings()).toEqual([]);
    expect(rows()).toEqual(["today", "worker", "yesterday", "older"]);
  });
});

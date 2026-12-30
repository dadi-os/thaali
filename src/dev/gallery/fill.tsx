import { fillEntries, siteIcons, type FillState } from "../../features/web/local/fill";
import { FillList } from "../../features/web/local/FillList";
import { TabStage } from "../../features/web/command/stage";
import { WebHead } from "../../features/web/command/WebHead";
import type { ChaaviItem, ChaaviItemType } from "../../types/chaavi";
import { items } from "../fixtures/chaavi";
import { ago, DAY } from "../fixtures/time";
import { fixtureTab } from "../fixtures/web";
import { CASES } from "./cases";

/** The Chaavi fill list in each of its states, from the fixture vault, as its overlay view draws it over a local page. */

const noop = () => undefined;
const NOW = Date.now();

/** The fixture vault with a second login for one site, so a site with a choice can be shown. */
function vault(scenario: "normal" | "many" = "normal"): ChaaviItem[] {
  const all = items(scenario);
  const github = all.find((item) => item.name === "GitHub");
  const second: ChaaviItem[] = github?.type === "login" ? [{ ...github, id: `${github.id}-work`, name: "GitHub (work)", lastUsed: { at: ago(9 * DAY), by: "thaali", how: "login" }, login: { ...github.login, username: "ankur@work.example.test" } }] : [];
  return [...all, ...second];
}

/** A made-up site mark, standing in for the icon Nas serves for an open tab. */
const MARK = (hue: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="hsl(${hue} 55% 45%)"/><circle cx="16" cy="16" r="6" fill="#fff"/></svg>`)}`;
/** Open tabs on two of the vault's sites; the other logins have no tab, so they keep the type glyph. */
const icons = siteIcons(
  [fixtureTab("i1", "w", 0, false, "Sign in", "https://github.com/login", { favicon_url: "210" }), fixtureTab("i2", "w", 1, false, "Account", "https://account.apple.com/", { favicon_url: "20" }), fixtureTab("i3", "w", 2, false, "Service 2", "https://service-2.example.test/", { favicon_url: "140" })],
  (favicon) => MARK(Number(favicon)),
);

const list = (url: string, page: ChaaviItemType[], scenario: "normal" | "many" = "normal"): FillState => ({ kind: "list", entries: fillEntries(vault(scenario), url, icons), page });

/** The list on the ground a page would give it, with room for its shadow. */
function Over({ state, host }: { state: FillState; host: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", width: 400, minHeight: 440, padding: 24, background: "var(--paper)" }}>
      <div>
        <FillList state={state} host={host} now={NOW} onFill={noop} onUnlock={noop} />
      </div>
    </div>
  );
}

CASES["web.fill.site"] = () => <Over state={list("https://github.com/login", ["login"])} host="github.com" />;
CASES["web.fill.checkout"] = () => <Over state={list("https://shop.example.test/checkout", ["card", "identity"])} host="shop.example.test" />;
CASES["web.fill.empty"] = () => <Over state={list("https://news.example.test/", [])} host="news.example.test" />;
CASES["web.fill.many"] = () => <Over state={list("https://github.com/login", ["login"], "many")} host="github.com" />;
CASES["web.fill.loading"] = () => <Over state={{ kind: "loading" }} host="github.com" />;
CASES["web.fill.locked"] = () => <Over state={{ kind: "locked" }} host="github.com" />;
CASES["web.fill.unreachable"] = () => <Over state={{ kind: "unreachable" }} host="github.com" />;
CASES["web.fill.insecure"] = () => <Over state={{ kind: "insecure" }} host="intranet.example.test" />;

/** The list where it opens: under the Chaavi key of a local tab's toolbar, over the page's top right corner. */
CASES["web.fill.inplace"] = () => {
  const tab = { ...fixtureTab("m", "w", 0, false, "Sign in to GitHub", "https://github.com/login"), where: "local" as const, state: "live" as const, can_back: true };
  return (
    <div className="web-page" style={{ position: "relative", display: "flex", flexDirection: "column", width: 960, height: 560, background: "var(--bone)" }}>
      <TabStage tab={tab} tree={{ rev: 1, workspaces: [], folders: [], tabs: [tab] }}>
        <WebHead tab={tab} downloads={[]} blocked={null} zoom={1} onNavigate={noop} onFit={noop} onFill={noop} onDownloads={noop} onMenu={noop} onLeave={noop} />
      <div style={{ position: "relative", flex: 1, background: "var(--paper)" }}>
        <div style={{ position: "absolute", top: 6, right: 12 }}>
          <FillList state={list("https://github.com/login", ["login"])} host="github.com" now={NOW} onFill={noop} onUnlock={noop} />
        </div>
      </div>
      </TabStage>
    </div>
  );
};

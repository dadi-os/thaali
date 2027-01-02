import { beforeEach, describe, expect, it } from "vitest";
import { setBrowserEngine, type BrowserEngine } from "../../../shared/desktop/browser";
import { pageViews } from "./pageViews";

const calls: string[] = [];
const named = (views: { tab: string }[]) => views.map((view) => view.tab).join(",");
const engine = {
  open: async (tab: string, _workspace: string, _url: string, _rect: unknown, beside?: boolean) => void calls.push(`open ${tab}${beside ? " beside" : ""}`),
  show: async (tab: string, focus?: boolean) => void calls.push(`show ${tab}${focus === undefined ? "" : ` ${focus}`}`),
  place: async (views: { tab: string }[], focus?: string) => void calls.push(`place ${named(views)} ${focus ?? "-"}`),
  hideAll: async () => void calls.push("hideAll"),
  setRect: async (rect: { x: number }) => void calls.push(`rect ${rect.x}`),
  setRects: async (views: { tab: string }[]) => void calls.push(`rects ${named(views)}`),
  round: async (tab: string, radius: number) => (calls.push(`round ${tab} ${radius}`), true),
} as unknown as BrowserEngine;

const rect = (x: number) => ({ x, y: 0, width: 400, height: 300 });
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const open = (tab: string, x = 0, focus = true) => pageViews.open(tab, "w", "https://a.example/", rect(x), focus);
const pair = async () => {
  pageViews.together(["a", "b"], "a");
  await Promise.all([open("a"), open("b", 400)]);
  await settled();
  calls.length = 0;
};

beforeEach(() => {
  calls.length = 0;
  pageViews.reset();
  setBrowserEngine(engine);
});

describe("a page shown alone", () => {
  it("is driven with the single view calls", async () => {
    await open("a");
    await pageViews.move("a", rect(7));
    await pageViews.show("a", false);
    await pageViews.hide("a");
    expect(calls).toEqual(["open a", "rect 7", "show a false", "hideAll"]);
  });

  it("takes the place of the one before it", async () => {
    await open("a");
    await open("b");
    calls.length = 0;
    await pageViews.hide("a");
    await pageViews.move("a", rect(9));
    expect(calls).toEqual([]);
  });

  it("stays alone when only one page is declared together", async () => {
    pageViews.together(["a"], "a");
    await open("a");
    await settled();
    expect(calls).toEqual(["open a"]);
  });
});

describe("pages shown together", () => {
  it("are opened beside each other and placed together, the keyboard given to the focused pane only, again once its page has opened", async () => {
    pageViews.together(["a", "b"], "a");
    void open("a");
    void open("b", 400);
    await settled();
    expect(calls).toEqual(["open a beside", "open b beside", "place a,b a", "place a,b a"]);
  });

  it("leaves the keyboard where it is when an unfocused pane comes back", async () => {
    await pair();
    await pageViews.hide("b");
    await pageViews.show("b");
    expect(calls).toEqual(["place a -", "place a,b -"]);
  });

  it("moves each in its own rect", async () => {
    await pair();
    await pageViews.move("b", rect(500));
    expect(calls).toEqual(["rects b"]);
  });

  it("gives the keyboard to a pane on screen when asked", async () => {
    await pair();
    pageViews.focus("b");
    await settled();
    expect(calls).toEqual(["place a,b b"]);
  });

  it("calls hideAll at once when the last one is hidden", async () => {
    await pair();
    void pageViews.hide("a");
    void pageViews.hide("b");
    expect(calls).toEqual(["hideAll"]);
    await settled();
    expect(calls).toEqual(["hideAll"]);
  });

  it("goes back to showing alone when the group ends with one page left", async () => {
    await pair();
    await pageViews.hide("b");
    calls.length = 0;
    pageViews.together([], null);
    await settled();
    expect(calls).toEqual(["show a false"]);
  });

  it("is forgotten by a reset", async () => {
    await pair();
    pageViews.reset();
    await open("a");
    expect(calls).toEqual(["open a"]);
  });

  it("lets a page outside the group take every pane off", async () => {
    await pair();
    await open("c");
    await settled();
    expect(calls).toEqual(["open c"]);
  });
});

describe("a group that ends before it was placed", () => {
  it("shows alone the page left of two that were opened beside each other in the same task", async () => {
    pageViews.together(["a", "b"], "a");
    void open("a");
    void open("b", 400);
    void pageViews.hide("b");
    pageViews.together(["a"], "a");
    await settled();
    expect(calls).toEqual(["open a beside", "open b beside", "show a true"]);
  });
});

describe("pages in the panes of a composed tab", () => {
  it("have their corners rounded while they are panes, and squared when they are not", async () => {
    pageViews.together(["a", "b"], "a", 10);
    pageViews.together(["a", "b"], "b", 10);
    pageViews.together(["a"], "a", 0);
    await settled();
    expect(calls.filter((call) => call.startsWith("round"))).toEqual(["round a 10", "round b 10", "round a 0", "round b 0"]);
    expect(pageViews.clips()).toBe(true);
  });
});

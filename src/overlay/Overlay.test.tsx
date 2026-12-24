// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { cardsOf } from "./Overlay";

describe("the cards an overlay's view is cut to", () => {
  it("are its toasts and floating panels, outermost only, each with its corner and how see-through it is drawn", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div style="opacity:0.5"><div class="tst" style="border-radius:14px"></div></div><div class="floating" style="border-radius:8px"><div class="floating"></div></div>';
    document.body.append(root);
    const cards = cardsOf(root);
    expect(cards.map((card) => [card[4], card[5]])).toEqual([[14, 0.5], [8, 1]]);
    root.remove();
  });

  it("is the surface itself when it marks no card", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>plain</p>";
    document.body.append(root);
    expect(cardsOf(root)).toHaveLength(1);
    root.remove();
  });
});

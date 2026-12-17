import { describe, expect, it } from "vitest";
import { createScrollPredictor } from "./scroll";

describe("scroll predictor", () => {
  it("leads the page by what was sent, up to the bleed", () => {
    const predictor = createScrollPredictor(100);
    expect(predictor.predict(60)).toBe(60);
    expect(predictor.predict(80)).toBe(100);
    expect(predictor.predict(-300)).toBe(-100);
  });

  it("has no lead without a bleed", () => {
    expect(createScrollPredictor(0).predict(50)).toBe(0);
  });

  it("gives the lead back as the page catches up", () => {
    const predictor = createScrollPredictor(100);
    predictor.predict(80);
    expect(predictor.confirm(30)).toBe(50);
    expect(predictor.confirm(110)).toBe(0);
  });
});

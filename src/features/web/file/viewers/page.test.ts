import { describe, expect, it } from "vitest";
import { pageDocument } from "./page";

describe("an HTML file's rendered document", () => {
  it("keeps the page off the network and sends its links nowhere, after the doctype so it stays a standards page", () => {
    const made = pageDocument("<!DOCTYPE html>\n<html><body><a href=\"https://example.com/\">out</a></body></html>");
    expect(made.startsWith("<!DOCTYPE html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';")).toBe(true);
    expect(made).toContain("<base target=\"_blank\">");
    expect(made.endsWith("\n<html><body><a href=\"https://example.com/\">out</a></body></html>")).toBe(true);
  });

  it("leads a fragment with no doctype", () => {
    expect(pageDocument("<p>hi</p>")).toMatch(/^<meta http-equiv="Content-Security-Policy"[^>]*><base target="_blank"><p>hi<\/p>$/);
  });
});

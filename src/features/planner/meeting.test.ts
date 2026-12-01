import { describe, expect, it } from "vitest";
import type { Plan } from "../../types/planner";
import { meetingLink, meetingPasscode, placeIsOnlyLink } from "./meeting";

const base: Pick<Plan, "place" | "body" | "notes"> = { place: null, body: null, notes: [] };
const place = (title: string, address: string | null) => ({ id: "p", title, address, room: null });

describe("meetingLink", () => {
  it("takes Yaad's join_url first, named by its service, over a link in the plan's words", () => {
    const zoom = "https://msu.zoom.us/j/98765432100?pwd=abc";
    expect(meetingLink({ ...base, join_url: zoom, body: "Backup: https://meet.google.com/abc-defg-hij" })).toEqual({ url: zoom, service: "Zoom", host: "msu.zoom.us", source: "join_url" });
  });

  it("calls a join_url on an unknown host a video call", () => {
    expect(meetingLink({ ...base, join_url: "https://calls.example.org/r/42" })).toMatchObject({ service: "Video call", host: "calls.example.org" });
  });

  it("falls back to the plan's words when join_url is null, missing or not a URL", () => {
    const words = { ...base, body: "Join at https://meet.google.com/abc-defg-hij" };
    expect(meetingLink({ ...words, join_url: null })?.source).toBe("body");
    expect(meetingLink(words)?.source).toBe("body");
    expect(meetingLink({ ...words, join_url: "not a link" })?.source).toBe("body");
    expect(meetingLink({ ...base, join_url: null })).toBeNull();
  });

  it("names the service and host of a link in the place's address", () => {
    expect(meetingLink({ ...base, place: place("Standup", "https://meet.google.com/abc-defg-hij") })).toEqual({ url: "https://meet.google.com/abc-defg-hij", service: "Google Meet", host: "meet.google.com", source: "address" });
  });

  it("reads the place title, then the body, then the notes, in that order", () => {
    expect(meetingLink({ ...base, place: place("zoom.us/j/123456", null) })).toMatchObject({ service: "Zoom", url: "https://zoom.us/j/123456", source: "title" });
    expect(meetingLink({ ...base, body: "Join at https://us02web.zoom.us/j/99?pwd=x, bring notes." })).toMatchObject({ service: "Zoom", host: "us02web.zoom.us", url: "https://us02web.zoom.us/j/99?pwd=x", source: "body" });
    expect(meetingLink({ ...base, notes: [{ id: "n", title: "Call", body: "teams.microsoft.com/l/meetup-join/abc" }] })).toMatchObject({ service: "Microsoft Teams", source: "note" });
  });

  it("knows the other services, and calls a plain one a video call", () => {
    expect(meetingLink({ ...base, body: "https://teams.live.com/meet/1" })?.service).toBe("Microsoft Teams");
    expect(meetingLink({ ...base, body: "https://acme.webex.com/meet/jo" })?.service).toBe("Webex");
    expect(meetingLink({ ...base, body: "https://whereby.com/room" })?.service).toBe("Whereby");
    expect(meetingLink({ ...base, body: "https://meet.jit.si/room" })?.service).toBe("Video call");
  });

  it("is null for a plan with no call link, even one that mentions other links", () => {
    expect(meetingLink({ ...base, place: place("Wells Hall", "619 Red Cedar Rd"), body: "Notes at https://example.com/doc" })).toBeNull();
    expect(meetingLink(base)).toBeNull();
  });

  it("recognises a place that is nothing but the link, so no second row repeats it", () => {
    const link = meetingLink({ ...base, place: place("Zoom", "https://zoom.us/j/1") })!;
    expect(placeIsOnlyLink({ place: place("Zoom", "https://zoom.us/j/1") }, link)).toBe(true);
    expect(placeIsOnlyLink({ place: place("Wells Hall", "619 Red Cedar Rd") }, link)).toBe(false);
    expect(placeIsOnlyLink({ place: null }, link)).toBe(true);
  });
});

describe("meetingPasscode", () => {
  const plan = { title: "Advisor meeting", place: null, body: null, notes: [] } as Pick<Plan, "title" | "place" | "body" | "notes">;
  const bare = { url: "https://msu.zoom.us/j/98765432100", service: "Zoom", host: "msu.zoom.us", source: "join_url" } as const;

  it("keeps the address exactly as given, pwd and all", () => {
    const url = "https://msu.zoom.us/j/98765432100?pwd=AbC.1";
    expect(meetingLink({ ...base, join_url: url })?.url).toBe(url);
    expect(meetingLink({ ...base, body: `Join ${url} today` })?.url).toBe(url);
  });

  it("finds a numeric passcode written in the body, the place or a note when the link has none", () => {
    expect(meetingPasscode({ ...plan, body: "Zoom ID 987 6543 2100\nPasscode: 482913" }, bare)).toBe("482913");
    expect(meetingPasscode({ ...plan, place: place("Zoom", "Password 7781") }, bare)).toBe("7781");
    expect(meetingPasscode({ ...plan, notes: [{ id: "n", title: "Dial in", body: "meeting passcode = 120034" }] }, bare)).toBe("120034");
  });

  it("shows none when the link already carries pwd, or the plan writes none, or only a word", () => {
    expect(meetingPasscode({ ...plan, body: "Passcode: 482913" }, { ...bare, url: `${bare.url}?pwd=abc` })).toBeNull();
    expect(meetingPasscode(plan, bare)).toBeNull();
    expect(meetingPasscode({ ...plan, body: "Passcode: sent by email" }, bare)).toBeNull();
  });
});

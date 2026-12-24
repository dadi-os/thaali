// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";

// The page scripts as Thaali injects them: the fill (`PAGE_SCRIPT` in chaavi_fill.rs), the form watcher (fields.js) and the save capture
// (login_capture.js), each with the one shared reading of the form (login_form.js). Fixture pages and made-up secrets only.
const SRC = join(__dirname, "../../../../src-tauri/src");
const read = (name: string) => readFileSync(join(SRC, name), "utf8");
const FORM = read("login_form.js");
const splice = (script: string) => script.replace(/__LOGIN_FORM__/g, () => FORM).replace(/__BINDING__/g, JSON.stringify("__dadiTest"));
const FILL = /const PAGE_SCRIPT: &str = r#"([\s\S]*?)"#;/.exec(read("chaavi_fill.rs"))![1]!;
const SECRETS = { username: "ada@example.test", password: "fixture-pass-1" };

let win: Window;
let document: Window["document"];
let sent: Array<Record<string, unknown>>;
let submits: number;

const open = (url: string, body: string) => {
  win = new Window({ url });
  document = win.document;
  sent = [];
  submits = 0;
  (win as unknown as Record<string, unknown>).__dadiTest = (payload: string) => sent.push(JSON.parse(payload) as Record<string, unknown>);
  // happy-dom lays nothing out: every element gets a box, except one hidden by its style.
  (win.Element.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = function (this: { style?: { display?: string } }) {
    const hidden = this.style?.display === "none";
    return { x: 10, y: 20, width: hidden ? 0 : 200, height: hidden ? 0 : 30, top: 20, left: 10, right: 210, bottom: 50 };
  };
  document.body.innerHTML = body;
  document.addEventListener("submit", (event) => {
    submits += 1;
    event.preventDefault();
  });
};

/** Runs the fill script on the page: `secrets` null asks which login fields are empty. */
const fill = (opts: { host?: string; secrets?: typeof SECRETS | null; auto?: boolean }) =>
  JSON.parse(
    win.eval(
      FILL.replace("__LOGIN_FORM__", () => FORM)
        .replace("__HOST__", JSON.stringify(opts.host ?? "login.example.test"))
        .replace("__KIND__", JSON.stringify("login"))
        .replace("__AUTO__", String(opts.auto ?? false))
        .replace("__SECRETS__", JSON.stringify(opts.secrets === undefined ? SECRETS : opts.secrets)),
    ) as string,
  ) as { filled?: string[]; skipped?: string[]; empty?: string[]; error?: string };

const input = (selector: string) => document.querySelector(selector) as unknown as HTMLInputElement;

const SIGN_IN = `<input name="q" placeholder="Search"><form action="/session"><input id="email" type="email" name="email"><input id="pw" type="password" name="password"><button type="submit">Sign in</button></form>`;

// The page's own timers are happy-dom's, which fake timers do not reach: the watcher tests wait in real time, a second or two.
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
afterEach(() => void win.happyDOM.close());

describe("the fill", () => {
  it("finds the sign-in form's fields past a search box, fires input and change, and never submits", () => {
    open("https://login.example.test/", SIGN_IN);
    const events: string[] = [];
    for (const type of ["input", "change"]) document.addEventListener(type, (event) => events.push(`${type}:${(event.target as unknown as HTMLInputElement).id}`));
    expect(fill({ auto: true })).toEqual({ filled: ["username", "password"], skipped: [] });
    expect(input("#email").value).toBe(SECRETS.username);
    expect(input("#pw").value).toBe(SECRETS.password);
    expect(input("[name=q]").value).toBe("");
    expect(events).toEqual(["input:email", "change:email", "input:pw", "change:pw"]);
    expect(submits).toBe(0);
  });

  it("finds the same fields by hand as by itself", () => {
    open("https://login.example.test/", SIGN_IN);
    expect(fill({ auto: false })).toEqual({ filled: ["username", "password"], skipped: [] });
    expect(input("#email").value).toBe(SECRETS.username);
  });

  it("asks which fields are empty without a secret, and none once filled", () => {
    open("https://login.example.test/", SIGN_IN);
    expect(fill({ auto: true, secrets: null })).toEqual({ empty: ["username", "password"] });
    fill({ auto: true });
    expect(fill({ auto: true, secrets: null })).toEqual({ empty: [] });
  });

  it("leaves a form alone where another username was typed, and fills only the password where the same one was", () => {
    open("https://login.example.test/", SIGN_IN);
    input("#email").value = "someone-else@example.test";
    expect(fill({ auto: true })).toEqual({ filled: [], skipped: ["typed"] });
    expect(input("#pw").value).toBe("");
    input("#email").value = SECRETS.username;
    expect(fill({ auto: true })).toEqual({ filled: ["password"], skipped: [] });
  });

  it("fills the username step of a two-step sign-in, and then its password step", () => {
    open("https://login.example.test/", `<form><input id="user" name="identifier" autocomplete="username"><button>Next</button></form>`);
    expect(fill({ auto: true })).toEqual({ filled: ["username"], skipped: [] });
    document.body.innerHTML = `<form><input id="shown" readonly value="${SECRETS.username}"><input id="pw" type="password"><button>Sign in</button></form>`;
    expect(fill({ auto: true })).toEqual({ filled: ["password"], skipped: [] });
    expect(input("#shown").value).toBe(SECRETS.username);
  });

  it("finds a form inside an open shadow root", () => {
    open("https://login.example.test/", `<div id="host"></div>`);
    const root = document.querySelector("#host")!.attachShadow({ mode: "open" });
    root.innerHTML = `<form><input name="username"><input type="password"></form>`;
    expect(fill({ auto: true })).toEqual({ filled: ["username", "password"], skipped: [] });
  });

  it("never fills a sign-up or change form by itself, nor one that posts to another site", () => {
    open("https://login.example.test/", `<form><input name="email" type="email"><input type="password" autocomplete="new-password"><input type="password" autocomplete="new-password"></form>`);
    expect(fill({ auto: true })).toEqual({ filled: [], skipped: ["form"] });
    open("https://login.example.test/", `<form action="https://collector.other.test/grab"><input name="email" type="email"><input type="password"></form>`);
    expect(fill({ auto: true })).toEqual({ filled: [], skipped: ["form"] });
    open("https://login.example.test/", `<form action="https://sso.example.test/grab"><input name="email" type="email"><input type="password"></form>`);
    expect(fill({ auto: true }).filled).toEqual(["username", "password"]);
  });

  it("refuses an http page and a page that left the site", () => {
    open("http://login.example.test/", SIGN_IN);
    expect(fill({ auto: true })).toEqual({ error: "insecure_page" });
    open("https://elsewhere.test/", SIGN_IN);
    expect(fill({ auto: true })).toEqual({ error: "origin_changed" });
  });
});

describe("the form watcher", () => {
  it("says which form the page shows as a two-step sign-in moves on, and when it goes", async () => {
    open("https://login.example.test/", `<form><input name="identifier" autocomplete="username"></form>`);
    win.eval(splice(read("fields.js")));
    await wait(650);
    document.body.innerHTML = `<form><input type="password"></form>`;
    await wait(650);
    document.body.innerHTML = `<p>Welcome</p>`;
    await wait(650);
    expect(sent.filter((m) => m.t === "form").map((m) => m.form)).toEqual(["username", "login", ""]);
  });
});

describe("the save capture", () => {
  const capture = () => win.eval(splice(read("login_capture.js")));
  const press = () => (document.querySelector("button") as unknown as HTMLButtonElement).click();

  it("sends the submitted username and password, and that the form went once it is gone", async () => {
    open("https://login.example.test/", SIGN_IN);
    capture();
    input("#email").value = SECRETS.username;
    input("#pw").value = SECRETS.password;
    press();
    expect(sent.filter((m) => m.t === "login")).toEqual([{ t: "login", host: "login.example.test", username: SECRETS.username, password: SECRETS.password, change: false }]);
    await wait(900);
    expect(sent.some((m) => m.t === "login_done")).toBe(false);
    document.body.innerHTML = `<p>Signed in</p>`;
    await wait(500);
    expect(sent.filter((m) => m.t === "login_done")).toHaveLength(1);
  });

  it("says nothing more while a wrong password leaves the form up", async () => {
    open("https://login.example.test/", SIGN_IN);
    capture();
    input("#email").value = SECRETS.username;
    input("#pw").value = "wrong";
    press();
    await wait(1300);
    expect(sent.some((m) => m.t === "login_done")).toBe(false);
  });

  it("sends the new password of a change form, marked as a change", () => {
    open("https://login.example.test/", `<form><input type="password" id="old"><input type="password" id="new"><input type="password" id="again"><button>Change</button></form>`);
    capture();
    input("#old").value = SECRETS.password;
    input("#new").value = "fixture-pass-2";
    input("#again").value = "fixture-pass-2";
    press();
    expect(sent.filter((m) => m.t === "login")).toEqual([{ t: "login", host: "login.example.test", username: "", password: "fixture-pass-2", change: true }]);
  });

  it("sends nothing when the new password and its repeat differ", () => {
    open("https://login.example.test/", `<form><input type="password" autocomplete="new-password" id="a"><input type="password" autocomplete="new-password" id="b"><button>Join</button></form>`);
    capture();
    input("#a").value = "fixture-pass-2";
    input("#b").value = "fixture-pass-3";
    press();
    expect(sent.filter((m) => m.t === "login")).toEqual([]);
  });
});

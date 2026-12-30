// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";

// The page scripts as Thaali injects them: the form watcher (form_watch.js) and the save capture (login_capture.js), each with the one shared
// reading of the form (login_form.js). The fill has its own tests (fillPage.test.ts). Fixture pages and made-up secrets only.
const SRC = join(__dirname, "../../../../src-tauri/src");
const read = (name: string) => readFileSync(join(SRC, name), "utf8");
const FORM = read("login_form.js");
const SECRETS = { username: "ada@example.test", password: "fixture-pass-1" };
const splice = (script: string) => script.replace(/__LOGIN_FORM__/g, () => FORM).replace(/__BINDING__/g, JSON.stringify("__dadiTest"));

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

const input = (selector: string) => document.querySelector(selector) as unknown as HTMLInputElement;

const SIGN_IN = `<input name="q" placeholder="Search"><form action="/session"><input id="email" type="email" name="email"><input id="pw" type="password" name="password"><button type="submit">Sign in</button></form>`;

// The page's own timers are happy-dom's, which fake timers do not reach: the watcher tests wait in real time, a second or two.
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
afterEach(() => void win.happyDOM.close());

describe("the form watcher", () => {
  it("says which form the page shows as a two-step sign-in moves on, and when it goes", async () => {
    open("https://login.example.test/", `<form><input name="identifier" autocomplete="username"></form>`);
    win.eval(splice(read("form_watch.js")));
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

// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";

// The fill's page script as Thaali injects it (fill_page.js, with the shared reading of a sign-in form spliced in). Fixture pages and made-up values only.
const SRC = join(__dirname, "../../../../src-tauri/src");
const SCRIPT = readFileSync(join(SRC, "fill_page.js"), "utf8").replace("__LOGIN_FORM__", () => readFileSync(join(SRC, "login_form.js"), "utf8"));

let win: Window;
let document: Window["document"];
let submits: number;

const open = (url: string, body: string) => {
  win = new Window({ url });
  document = win.document;
  submits = 0;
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

type Answer = { filled?: string[]; skipped?: string[]; wants?: string[]; has?: string[]; error?: string };

/** Runs the script on the page: no `values` asks which fields the page has for the type, no `type` which types it has fields for. */
const run = (type: string | null, values: Record<string, string> | null = null, opts: { host?: string | null; custom?: string[] } = {}) =>
  JSON.parse(
    win.eval(
      SCRIPT.replace("__HOST__", JSON.stringify(opts.host === undefined ? "shop.example.test" : opts.host))
        .replace("__TYPE__", JSON.stringify(type))
        .replace("__CUSTOM__", JSON.stringify(opts.custom ?? []))
        .replace("__VALUES__", JSON.stringify(values)),
    ) as string,
  ) as Answer;

const field = (selector: string) => document.querySelector(selector) as unknown as HTMLInputElement;
const PAGE = "https://shop.example.test/";
const LOGIN = { username: "robin@example.test", password: "fixture-pass-1" };
const SIGN_IN = `<input name="q" placeholder="Search"><form action="/session"><input id="email" type="email" name="email"><input id="pw" type="password" name="password"><button type="submit">Sign in</button></form>`;

afterEach(() => void win.happyDOM.close());

describe("a login", () => {
  it("fills the sign-in form's fields past a search box, fires input and change, and never submits", () => {
    open(PAGE, SIGN_IN);
    const events: string[] = [];
    for (const type of ["input", "change"]) document.addEventListener(type, (event) => events.push(`${type}:${(event.target as unknown as HTMLInputElement).id}`));
    expect(run("login")).toEqual({ wants: ["username", "password"] });
    expect(field("#email").value).toBe("");
    expect(run("login", LOGIN)).toEqual({ filled: ["username", "password"], skipped: [] });
    expect(field("#email").value).toBe(LOGIN.username);
    expect(field("#pw").value).toBe(LOGIN.password);
    expect(field("[name=q]").value).toBe("");
    expect(events).toEqual(["input:email", "change:email", "input:pw", "change:pw"]);
    expect(submits).toBe(0);
  });

  it("fills over what was typed, since the person asked for it", () => {
    open(PAGE, SIGN_IN);
    field("#email").value = "someone-else@example.test";
    expect(run("login", LOGIN).filled).toEqual(["username", "password"]);
    expect(field("#email").value).toBe(LOGIN.username);
  });

  it("fills each step of a two-step sign-in, and a one-time code where the page asks for one", () => {
    open(PAGE, `<form><input id="user" name="identifier" autocomplete="username"><button>Next</button></form>`);
    expect(run("login", LOGIN)).toEqual({ filled: ["username"], skipped: [] });
    document.body.innerHTML = `<form><input id="shown" readonly value="${LOGIN.username}"><input id="pw" type="password"><button>Sign in</button></form>`;
    expect(run("login", LOGIN)).toEqual({ filled: ["password"], skipped: [] });
    document.body.innerHTML = `<form><input id="otp" autocomplete="one-time-code"></form>`;
    expect(run("login")).toEqual({ wants: ["code"] });
    expect(run("login", { code: "123456" })).toEqual({ filled: ["code"], skipped: [] });
    document.body.innerHTML = `<form><input id="v" name="verification_code" inputmode="numeric"></form>`;
    expect(run("login")).toEqual({ wants: ["code"] });
  });

  it("takes no postal or promo code for a one-time code, and skips a field Chaavi has nothing for", () => {
    open(PAGE, `<form><input name="email" type="email"><input type="password"><input name="promo_code"><input name="zip_code"></form>`);
    expect(run("login")).toEqual({ wants: ["username", "password"] });
    expect(run("login", { username: "", password: LOGIN.password })).toEqual({ filled: ["password"], skipped: ["username"] });
  });

  it("finds a form inside an open shadow root", () => {
    open(PAGE, `<div id="host"></div>`);
    document.querySelector("#host")!.attachShadow({ mode: "open" }).innerHTML = `<form><input name="username"><input type="password"></form>`;
    expect(run("login", LOGIN)).toEqual({ filled: ["username", "password"], skipped: [] });
  });
});

describe("the page it may fill", () => {
  it("refuses an http page and a page that left the site, and takes a subdomain of it", () => {
    open("http://shop.example.test/", SIGN_IN);
    expect(run("login", LOGIN)).toEqual({ error: "insecure_page" });
    open("https://elsewhere.test/", SIGN_IN);
    expect(run("login", LOGIN)).toEqual({ error: "origin_changed" });
    expect(field("#pw").value).toBe("");
    open("https://pay.shop.example.test/", SIGN_IN);
    expect(run("login", LOGIN).filled).toEqual(["username", "password"]);
  });
});

describe("a card", () => {
  const CARD = { number: "4111111111111111", cardholderName: "Robin Sample", code: "123", expMonth: "8", expYear: "2031", brand: "Visa" };

  it("fills the fields the page names, with the month and year apart", () => {
    open(PAGE, `<form><input id="n" autocomplete="cc-number"><input id="h" autocomplete="cc-name"><select id="m" autocomplete="cc-exp-month"><option value="">Month</option><option value="07">07 - July</option><option value="08">08 - August</option></select><select id="y" autocomplete="cc-exp-year"><option>2030</option><option>2031</option></select><input id="c" autocomplete="cc-csc" type="password"></form>`);
    expect(run("card")).toEqual({ wants: ["number", "cardholderName", "code", "expMonth", "expYear"] });
    expect(run("card", CARD).filled).toEqual(["number", "cardholderName", "code", "expMonth", "expYear"]);
    expect([field("#n").value, field("#h").value, field("#m").value, field("#y").value, field("#c").value]).toEqual([CARD.number, CARD.cardholderName, "08", "2031", "123"]);
  });

  it("fills one expiry field as MM/YY, found by what the fields read like when the page names nothing", () => {
    open(PAGE, `<form><input id="n" name="cardnumber" placeholder="Card number"><input id="e" name="exp-date" placeholder="MM / YY"><input id="c" name="cvc" placeholder="CVC"><input id="h" name="ccname" aria-label="Name on card"></form>`);
    expect(run("card", CARD).filled).toEqual(["number", "cardholderName", "code", "expiry"]);
    expect([field("#n").value, field("#e").value, field("#c").value, field("#h").value]).toEqual([CARD.number, "08/31", "123", CARD.cardholderName]);
  });

  it("writes a two-digit year where the field takes two", () => {
    open(PAGE, `<form><input autocomplete="cc-number"><input id="m" autocomplete="cc-exp-month" maxlength="2"><input id="y" autocomplete="cc-exp-year" maxlength="2"></form>`);
    run("card", CARD);
    expect([field("#m").value, field("#y").value]).toEqual(["08", "31"]);
  });
});

describe("an identity", () => {
  const WHO = { firstName: "Robin", lastName: "Sample", email: "robin@example.test", phone: "+15550100", address1: "12 Example Way", address2: "Flat 3", city: "London", state: "England", postalCode: "N1 9GU", country: "United Kingdom", company: "Example Ltd" };

  it("fills a named address form, choosing the country and state from lists", () => {
    open(PAGE, `<form><input id="f" autocomplete="given-name"><input id="l" autocomplete="family-name"><input id="e" type="email"><input id="t" type="tel"><input id="a1" autocomplete="address-line1"><input id="a2" autocomplete="address-line2"><input id="c" autocomplete="address-level2"><select id="s" autocomplete="address-level1"><option value="">State</option><option value="ENG">England</option></select><input id="z" autocomplete="postal-code"><select id="k" autocomplete="country"><option value="US">United States</option><option value="GB">United Kingdom</option></select></form>`);
    expect(run("identity", WHO).filled).toEqual(["firstName", "lastName", "email", "phone", "address1", "address2", "city", "state", "postalCode", "country"]);
    expect([field("#f").value, field("#l").value, field("#e").value, field("#t").value, field("#a1").value, field("#a2").value, field("#c").value, field("#s").value, field("#z").value, field("#k").value]).toEqual(["Robin", "Sample", WHO.email, WHO.phone, WHO.address1, WHO.address2, "London", "ENG", WHO.postalCode, "GB"]);
  });

  it("reads labels where the page names nothing, joins a full name, and leaves the search box and the password alone", () => {
    open(PAGE, `<input name="q" placeholder="Search"><form><label for="a">Full name</label><input id="a"><label for="b">Street address</label><input id="b"><label for="c">Town / City</label><input id="c"><label for="d">Postcode</label><input id="d"><label for="e">Company (optional)</label><input id="e"><input id="p" type="password" name="password"></form>`);
    expect(run("identity", WHO).filled).toEqual(["fullName", "company", "address1", "city", "postalCode"]);
    expect([field("#a").value, field("#b").value, field("#c").value, field("#d").value, field("#e").value]).toEqual(["Robin Sample", WHO.address1, "London", WHO.postalCode, WHO.company]);
    expect([field("[name=q]").value, field("#p").value]).toEqual(["", ""]);
  });

  it("asks for a secret only where the page has a field for it", () => {
    open(PAGE, `<form><input name="first_name"><input name="last_name"><input name="ssn" aria-label="Social Security number"></form>`);
    expect(run("identity")).toEqual({ wants: ["firstName", "lastName", "ssn"] });
    open(PAGE, `<form><input name="first_name"><input name="last_name"></form>`);
    expect(run("identity")).toEqual({ wants: ["firstName", "lastName"] });
  });
});

describe("the other item types", () => {
  it("fills a bank account's numbers", () => {
    open(PAGE, `<form><input id="h" name="account_holder_name"><input id="r" name="routing_number"><input id="a" name="account_number"><input id="i" name="iban"></form>`);
    expect(run("bankAccount")).toEqual({ wants: ["nameOnAccount", "routingNumber", "iban", "accountNumber"] });
    expect(run("bankAccount", { nameOnAccount: "Robin Sample", routingNumber: "110000000", accountNumber: "000123456789", iban: "GB00FIXT00000000000000" }).filled).toEqual(["nameOnAccount", "routingNumber", "iban", "accountNumber"]);
    expect([field("#h").value, field("#r").value, field("#a").value]).toEqual(["Robin Sample", "110000000", "000123456789"]);
  });

  it("fills a passport, whose names Chaavi keeps as given name and surname", () => {
    open(PAGE, `<form><input id="g" autocomplete="given-name"><input id="s" autocomplete="family-name"><input id="n" name="passport_number"><input id="b" name="date_of_birth"><input id="x" name="passport_expiry"><input id="c" name="nationality"></form>`);
    expect(run("passport", { givenName: "Robin", surname: "Sample", passportNumber: "X0000000", dateOfBirth: "1815-12-10", expirationDate: "2031-01-01", nationality: "British" }).filled).toEqual(["firstName", "lastName", "dateOfBirth", "passportNumber", "nationality", "expirationDate"]);
    expect([field("#g").value, field("#s").value, field("#n").value, field("#b").value, field("#x").value, field("#c").value]).toEqual(["Robin", "Sample", "X0000000", "1815-12-10", "2031-01-01", "British"]);
  });

  it("fills a driver's license", () => {
    open(PAGE, `<form><input id="n" name="drivers_license_number"><input id="s" name="license_state"><input id="x" name="license_expiration"></form>`);
    expect(run("driversLicense", { licenseNumber: "D0000000", issuingState: "Michigan", expirationDate: "2030-05-01" }).filled).toEqual(["licenseNumber", "expirationDate", "issuingState"]);
    expect([field("#n").value, field("#s").value, field("#x").value]).toEqual(["D0000000", "Michigan", "2030-05-01"]);
  });

  it("puts a note or a public key in the field that has the keyboard, else in the page's only text area", () => {
    open(PAGE, `<input id="t" name="title"><textarea id="k" name="key"></textarea>`);
    expect(run("sshKey", { publicKey: "ssh-ed25519 AAAAfixture" })).toEqual({ filled: ["publicKey"], skipped: [] });
    expect(field("#k").value).toBe("ssh-ed25519 AAAAfixture");
    field("#t").focus();
    expect(run("note", { notes: "Gate code fixture" })).toEqual({ filled: ["notes"], skipped: [] });
    expect(field("#t").value).toBe("Gate code fixture");
    open(PAGE, `<p>Nothing to type in</p>`);
    expect(run("note")).toEqual({ wants: [] });
  });

  it("fills a custom field into the field of the page that carries its name", () => {
    open(PAGE, SIGN_IN + `<label for="m">Member ID</label><input id="m"><input id="o" name="other">`);
    expect(run("login", null, { custom: ["Member ID", "Unrelated"] })).toEqual({ wants: ["username", "password", "custom:Member ID"] });
    expect(run("login", { ...LOGIN, "custom:Member ID": "M-0001" }, { custom: ["Member ID", "Unrelated"] }).filled).toEqual(["username", "password", "custom:Member ID"]);
    expect([field("#m").value, field("#o").value]).toEqual(["M-0001", ""]);
  });
});

describe("what a page has fields for", () => {
  const has = () => run(null, null, { host: null }).has;

  it("names the item types, from the page alone", () => {
    open(PAGE, SIGN_IN);
    expect(has()).toEqual(["login"]);
    open(PAGE, `<form><input autocomplete="given-name"><input autocomplete="family-name"><input autocomplete="address-line1"><input autocomplete="cc-number"><input autocomplete="cc-exp"></form>`);
    expect(has()).toEqual(["card", "identity"]);
    open(PAGE, `<form><input name="passport_number"><input name="iban"><input name="license_number"></form>`);
    expect(has()).toEqual(["bankAccount", "driversLicense", "passport"]);
    open(PAGE, `<input name="q" placeholder="Search"><form><input type="email" name="newsletter"></form>`);
    expect(has()).toEqual(["login"]);
    open(PAGE, `<p>An article</p><input name="q" placeholder="Search">`);
    expect(has()).toEqual([]);
  });
});

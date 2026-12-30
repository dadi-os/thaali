// Passkey probe: a page's WebAuthn sign-in answered with a passkey from Chaavi, on the built app, end to end.
//
// A debug build only: it reads the vault from THAALI_CHAAVI_BASE, which a release build ignores, so the vault here is a stand-in served from this
// script with a key made for the run. Never a real vault, never a real site: the page is served from here on http://localhost.
//
//   THAALI_MULTI_INSTANCE=1 THAALI_CHAAVI_BASE=http://127.0.0.1:9391 node scripts/smoke/launch.mjs --passkey-only -- <debug app binary>
//
// Checked: the page's request reaches the UI as a `passkey` event and waits; `browser_passkey` with an item makes `navigator.credentials.get` resolve
// with a real PublicKeyCredential whose signature verifies against the stand-in key, for this origin and challenge, with user presence, user
// verification and the backed-up flags set and a counter of 0; with no item, or a passkey that does not fit, the page gets NotAllowedError and the
// vault is asked nothing more; making a passkey, conditional mediation and another site's passkey are refused at once; a navigation ends a waiting
// request. Last, what the engine does with a request the app does not answer for (no Chaavi passkey involved) is measured and printed, not failed on.
import http from "node:http";
import crypto from "node:crypto";
import { appWindows } from "./windowopen.mjs";

const PAGE = `<!doctype html><title>passkey probe</title><p>passkey probe</p><script>
var r = {};
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const told = (c) => ({ ok: true, real: c instanceof PublicKeyCredential && c.response instanceof AuthenticatorAssertionResponse, id: b64(c.rawId), attachment: c.authenticatorAttachment,
  authData: b64(c.response.authenticatorData), clientData: b64(c.response.clientDataJSON), signature: b64(c.response.signature), userHandle: c.response.userHandle ? b64(c.response.userHandle) : null });
function ask(name, publicKey, more) {
  r[name] = null;
  const started = performance.now();
  const done = (v) => { r[name] = { ...v, ms: Math.round(performance.now() - started) } };
  navigator.credentials.get({ publicKey: { challenge: Uint8Array.from(atob(publicKey.challenge), (c) => c.charCodeAt(0)), rpId: publicKey.rpId, userVerification: "required",
    allowCredentials: (publicKey.allow || []).map((id) => ({ type: "public-key", id: Uint8Array.from(atob(id), (c) => c.charCodeAt(0)) })) }, ...(more || {}) })
    .then((c) => done(told(c)), (e) => done({ ok: false, error: e.name, message: e.message }));
}
function make(name) {
  r[name] = null;
  navigator.credentials.create({ publicKey: { challenge: new Uint8Array(16), rp: { id: "localhost", name: "probe" }, user: { id: new Uint8Array(8), name: "probe", displayName: "probe" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }] } })
    .then(() => { r[name] = { ok: true } }, (e) => { r[name] = { ok: false, error: e.name } });
}
// The engine's own WebAuthn, past the app's page script: what a site would meet if the app did not answer.
function native(name, ms) {
  r[name] = null;
  const started = performance.now();
  const stop = new AbortController();
  setTimeout(() => stop.abort(), ms);
  CredentialsContainer.prototype.get.call(navigator.credentials, { publicKey: { challenge: new Uint8Array(16), rpId: "localhost", timeout: ms * 2 }, signal: stop.signal })
    .then(() => { r[name] = { ok: true } }, (e) => { r[name] = { ok: false, error: e.name, message: String(e.message), ms: Math.round(performance.now() - started) } });
}
</script>`;

async function until(seconds, probe) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("timed out");
}

export async function passkeyProbe({ call, targets, connect, evaluate, siteOrigins, sleep, pid }) {
  const base = process.env.THAALI_CHAAVI_BASE;
  if (!base) throw new Error("THAALI_CHAAVI_BASE is not set: the probe needs a debug build pointed at its stand-in vault");
  const failures = [];
  const check = (ok, what) => {
    console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
    if (!ok) failures.push(what);
  };

  // The stand-in vault: three logins with a passkey, served the way Chaavi serves `/v1/items/:id/passkey`.
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pkcs8 = privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
  const credentialId = crypto.randomBytes(16).toString("base64");
  const userHandle = Buffer.from("probe-user").toString("base64");
  const passkey = (more) => ({ credentialId, rpId: "localhost", privateKey: pkcs8, userHandle, signCount: 0, resident: true, ...more });
  const vaultItems = { good: passkey({}), elsewhere: passkey({ rpId: "elsewhere.test" }), counted: passkey({ signCount: 5 }) };
  const vaultCalls = [];
  const vault = http.createServer((req, res) => {
    const item = /^\/v1\/items\/([^/]+)\/passkey$/.exec(req.url)?.[1];
    vaultCalls.push(`${req.method} ${req.url}`);
    res.setHeader("content-type", "application/json");
    if (req.method !== "POST" || !vaultItems[item]) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: { type: "not_found", message: "no such item" } }));
    }
    res.end(JSON.stringify(vaultItems[item]));
  });
  await new Promise((resolve, reject) => vault.once("error", reject).listen(Number(new URL(base).port), "127.0.0.1", resolve));

  const site = http.createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(req.url.startsWith("/next") ? "<!doctype html><title>next</title><p>next</p>" : PAGE);
  });
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  const origin = `http://localhost:${site.address().port}`;
  siteOrigins.push(origin);

  try {
    const rect = { x: 0, y: 0, width: 600, height: 400 };
    await call("browser_open", { tab: "pk", workspace: "smoke", url: `${origin}/`, rect, seq: 40 });
    const target = await until(30, async () => (await targets()).find((t) => t.url === `${origin}/` && t.type === "page"));
    // One session on the page for the whole probe: the engine drops a virtual authenticator when a DevTools session on its page detaches.
    const page = await connect(target);
    await until(30, async () => (await page("document.readyState")) === "complete" && (await page("typeof ask")) === "function");

    await evaluate(`(() => {
      window.__pk = [];
      const cb = window.__TAURI_INTERNALS__.transformCallback((e) => { if (e.payload && (e.payload.kind === 'passkey' || e.payload.kind === 'passkey_ended')) window.__pk.push(e.payload); });
      return window.__TAURI_INTERNALS__.invoke('plugin:event|listen', { event: 'browser-event', target: { kind: 'Any' }, handler: cb }).then(() => true);
    })()`);
    const events = () => evaluate("JSON.stringify(window.__pk)").then(JSON.parse);
    const result = (name) => page(`JSON.stringify(r[${JSON.stringify(name)}] ?? null)`).then(JSON.parse);
    const settled = (name, seconds = 15) => until(seconds, () => result(name));
    const answer = (request, item) => evaluate(`window.__TAURI_INTERNALS__.invoke('browser_passkey', ${JSON.stringify({ tab: "pk", request, item: item ?? null })}).then(() => 'ok', (e) => String(e))`);
    /** Starts a sign-in in the page and waits for the app to be asked about it. */
    const asked = async (name, publicKey) => {
      const before = (await events()).length;
      await page(`ask(${JSON.stringify(name)}, ${JSON.stringify(publicKey)}); 0`);
      return until(10, async () => (await events()).slice(before).find((e) => e.kind === "passkey" && e.op === "get"));
    };

    check((await page("PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()")) === false && (await page("PublicKeyCredential.isConditionalMediationAvailable()")) === false, "the page is told there is no platform authenticator and no conditional mediation");

    // 1. A sign-in with the vault's passkey.
    const challenge = crypto.randomBytes(32);
    const first = await asked("good", { challenge: challenge.toString("base64"), rpId: "localhost", allow: [credentialId] });
    check(first.tab === "pk" && first.rp_id === "localhost" && first.allow.length === 1 && first.allow[0] === credentialId && first.request !== "", `the app is asked: ${JSON.stringify({ ...first, allow: first.allow.length })}`);
    await sleep(1500);
    check((await result("good")) === null, "the page's request waits while the person is asked");
    const used = await answer(first.request, "good");
    check(used === "ok", `browser_passkey with the item answers ok (${used})`);
    const got = await settled("good");
    console.log(`passkey: sign-in settled in ${got.ms} ms: ${JSON.stringify({ ok: got.ok, error: got.error, message: got.message, real: got.real, attachment: got.attachment })}`);
    check(got.ok === true && got.real === true, "navigator.credentials.get resolved with a real PublicKeyCredential");
    if (got.ok) {
      const authData = Buffer.from(got.authData, "base64");
      const clientData = Buffer.from(got.clientData, "base64");
      const client = JSON.parse(clientData.toString("utf8"));
      const signed = Buffer.concat([authData, crypto.createHash("sha256").update(clientData).digest()]);
      check(crypto.verify("sha256", signed, publicKey, Buffer.from(got.signature, "base64")), "the signature verifies against the vault passkey's public key");
      check(got.id === credentialId && got.userHandle === userHandle, "it is the vault's credential, with its user handle");
      check(client.type === "webauthn.get" && client.origin === origin && Buffer.from(client.challenge, "base64url").equals(challenge), `the engine bound it to this origin and challenge (${client.origin})`);
      check(authData.subarray(0, 32).equals(crypto.createHash("sha256").update("localhost").digest()), "the relying party hash is the site's");
      const flags = authData[32];
      const counter = authData.readUInt32BE(33);
      check((flags & 0x01) !== 0 && (flags & 0x04) !== 0, `user presence and user verification are set (flags 0x${flags.toString(16)})`);
      check((flags & 0x08) !== 0 && (flags & 0x10) !== 0, "it says it is a backed-up passkey (BE and BS), as a Bitwarden-made one does");
      check(counter === 0, `the use counter is 0, as the passkey's other clients sign it (got ${counter})`);
    }

    // 2. Not now.
    const second = await asked("refused", { challenge: crypto.randomBytes(32).toString("base64"), rpId: "localhost" });
    check(second.allow.length === 0, "a request that names no credential is asked about too");
    const passkeyReads = () => vaultCalls.filter((c) => c.endsWith("/passkey")).length;
    const callsBefore = passkeyReads();
    check((await answer(second.request)) === "ok", "browser_passkey with no item answers ok");
    const refused = await settled("refused");
    check(refused.ok === false && refused.error === "NotAllowedError", `a refused request rejects with NotAllowedError (${refused.error})`);
    check(passkeyReads() === callsBefore, "the vault is not read for a refused request");
    check((await answer(second.request, "good")).startsWith("no_pending_passkey"), "an answered request cannot be answered again");

    // 3. A passkey that does not fit the request never reaches the engine.
    for (const [item, code] of [["elsewhere", "passkey_mismatch"], ["counted", "passkey_counter"], ["missing", "chaavi_error"]]) {
      const again = await asked(item, { challenge: crypto.randomBytes(32).toString("base64"), rpId: "localhost" });
      const said = await answer(again.request, item);
      const end = await settled(item);
      check(said.startsWith(code) && end.ok === false && end.error === "NotAllowedError", `${item}: the app says ${code} and the page gets NotAllowedError (${said.split(":")[0]}, ${end.error})`);
    }

    // 4. The same passkey works a second time (the first authenticator was taken away, a new one is made).
    const third = await asked("again", { challenge: crypto.randomBytes(32).toString("base64"), rpId: "localhost" });
    await answer(third.request, "good");
    const again = await settled("again");
    check(again.ok === true && Buffer.from(again.authData, "base64").readUInt32BE(33) === 0, `a second sign-in works and still signs counter 0 (${again.ok ? "ok" : again.error})`);

    // 5. Refused at once, with nobody asked.
    const quiet = (await events()).length;
    await page(`ask("othersite", ${JSON.stringify({ challenge: crypto.randomBytes(32).toString("base64"), rpId: "elsewhere.test" })}); 0`);
    const other = await settled("othersite");
    check(other.ok === false && other.error === "NotAllowedError", `a passkey of another site is refused (${other.error})`);
    await page(`ask("conditional", ${JSON.stringify({ challenge: crypto.randomBytes(32).toString("base64"), rpId: "localhost" })}, { mediation: "conditional" }); 0`);
    const conditional = await settled("conditional");
    check(conditional.ok === false && conditional.error === "NotAllowedError", `conditional mediation is refused (${conditional.error})`);
    check((await events()).length === quiet, "neither is asked about");
    await page(`make("create"); 0`);
    const created = await settled("create");
    const createEvent = (await events()).slice(quiet).find((e) => e.op === "create");
    check(created.ok === false && created.error === "NotAllowedError" && createEvent !== undefined && createEvent.rp_id === "localhost", `making a passkey is refused and the app is told (${created.error})`);

    // 6. What the engine itself does with a request the app does not answer: measured, never failed on.
    try {
      const before = appWindows(pid);
      await page(`native("native", 6000); 0`);
      await sleep(3000);
      const during = appWindows(pid);
      const native = await settled("native", 20);
      console.log(`passkey: engine alone (no virtual authenticator): ${JSON.stringify(native)}; windows before ${before?.length} and 3 s in ${during?.length}${during ? `: ${JSON.stringify(during.filter((w) => w.onscreen))}` : ""}`);
    } catch (error) {
      console.log(`passkey: engine alone not measured: ${error}`);
    }

    // 7. A navigation ends a waiting request.
    const last = await asked("leaving", { challenge: crypto.randomBytes(32).toString("base64"), rpId: "localhost" });
    const seen = (await events()).length;
    await call("browser_control", { tab: "pk", control: { op: "navigate", url: `${origin}/next` } });
    const ended = await until(10, async () => (await events()).slice(seen).find((e) => e.kind === "passkey_ended" && e.tab === "pk")).catch(() => null);
    check(ended !== null, "a navigation tells the app the request is over");
    await sleep(500);
    check((await answer(last.request, "good")).startsWith("no_pending_passkey"), "and its request can no longer be answered");

    // The app's sign-in sync talks to the same stand-in for its own purposes; only passkey reads are counted.
    const reads = vaultCalls.filter((c) => c.endsWith("/passkey"));
    check(reads.length === 5, `the vault was read once per passkey chosen, and never otherwise (${reads.length}: ${reads.join(", ")})`);
  } finally {
    vault.close();
    site.close();
  }
  if (failures.length > 0) throw new Error(`passkey probe: ${failures.length} failed: ${failures.join("; ")}`);
}

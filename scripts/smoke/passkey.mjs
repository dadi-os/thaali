// Passkey probe: a page makes a passkey that Chaavi keeps, then signs in with it, on the built app, end to end.
//
// A debug build only: it reads the vault from THAALI_CHAAVI_BASE, which a release build ignores, so the vault here is a stand-in served from this
// script. Never a real vault, never a real site: the page is served from here on http://localhost and plays the site, keeping the public key it is
// given when a passkey is made and verifying every sign-in against it.
//
//   THAALI_MULTI_INSTANCE=1 THAALI_CHAAVI_BASE=http://127.0.0.1:9391 node scripts/smoke/launch.mjs --passkey-only -- <debug app binary>
//
// With THAALI_PROBE_CHAAVI=<url of a throwaway Chaavi, see chaavi/dadi-tests/serve-local.sh> (and NODE_EXTRA_CA_CERTS naming its certificate) the
// stand-in hands every passkey the app makes, and every read of one, to that Chaavi, so the round trip runs through Chaavi's own routes and storage.
//
// Checked, making a passkey: the page's `navigator.credentials.create` reaches the UI as a `passkey` event and waits; `browser_passkey_make` has the
// engine make the key and the vault keep it (as a new login, or on a login without one) and only then does the page get a real PublicKeyCredential;
// a later sign-in with that vault passkey verifies against the public key the page was given, with a counter that rises each time; a vault that
// refuses, fails, or is too old to keep a passkey fails the page's request and the page gets no credential; a login that holds a passkey keeps it.
// Checked, signing in: a vault passkey a Bitwarden client made (counter 0) signs 0 with the backed-up flags; no item, a passkey that does not fit,
// conditional mediation and another site's passkey are refused; a navigation ends a waiting request. Last, two things are measured and printed, not
// failed on: what the engine's authenticator signs when loaded the way Nas's helper browser loaded it, and what the engine does with a request the
// app does not answer for.
import http from "node:http";
import crypto from "node:crypto";
import { appWindows } from "./windowopen.mjs";

const PAGE = `<!doctype html><title>passkey probe</title><p>passkey probe</p><script>
var r = {};
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const signed = (c) => ({ ok: true, real: c instanceof PublicKeyCredential && c.response instanceof AuthenticatorAssertionResponse, id: b64(c.rawId), attachment: c.authenticatorAttachment,
  authData: b64(c.response.authenticatorData), clientData: b64(c.response.clientDataJSON), signature: b64(c.response.signature), userHandle: c.response.userHandle ? b64(c.response.userHandle) : null });
function ask(name, publicKey, more) {
  r[name] = null;
  const started = performance.now();
  const done = (v) => { r[name] = { ...v, ms: Math.round(performance.now() - started) } };
  navigator.credentials.get({ publicKey: { challenge: bytes(publicKey.challenge), rpId: publicKey.rpId, userVerification: "required",
    allowCredentials: (publicKey.allow || []).map((id) => ({ type: "public-key", id: bytes(id) })) }, ...(more || {}) })
    .then((c) => done(signed(c)), (e) => done({ ok: false, error: e.name, message: e.message }));
}
function make(name, o) {
  r[name] = null;
  navigator.credentials.create({ publicKey: { challenge: bytes(o.challenge), rp: { id: "localhost", name: "Probe site" }, user: { id: bytes(o.user), name: o.userName, displayName: "Probe Person" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }], authenticatorSelection: { residentKey: "required", userVerification: "required" }, attestation: "none",
    excludeCredentials: (o.exclude || []).map((id) => ({ type: "public-key", id: bytes(id) })) } })
    .then((c) => { r[name] = { ok: true, real: c instanceof PublicKeyCredential && c.response instanceof AuthenticatorAttestationResponse, id: b64(c.rawId), attachment: c.authenticatorAttachment,
      authData: b64(c.response.getAuthenticatorData()), publicKey: b64(c.response.getPublicKey()), alg: c.response.getPublicKeyAlgorithm(), clientData: b64(c.response.clientDataJSON) } },
      (e) => { r[name] = { ok: false, error: e.name, message: e.message } });
}
// The engine's own WebAuthn, past the app's page script.
function native(name, ms, allow) {
  r[name] = null;
  const started = performance.now();
  const stop = new AbortController();
  setTimeout(() => stop.abort(), ms);
  CredentialsContainer.prototype.get.call(navigator.credentials, { publicKey: { challenge: new Uint8Array(16), rpId: "localhost", timeout: ms * 2, allowCredentials: (allow || []).map((id) => ({ type: "public-key", id: bytes(id) })) }, signal: stop.signal })
    .then((c) => { r[name] = signed(c) }, (e) => { r[name] = { ok: false, error: e.name, message: String(e.message), ms: Math.round(performance.now() - started) } });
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

/** A raw DevTools session on a page target, for the calls `connect` has no word for. */
async function session(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d);
    waiting.delete(d.id);
  };
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = ++id;
      waiting.set(i, (d) => (d.error ? reject(new Error(JSON.stringify(d.error))) : resolve(d.result)));
      ws.send(JSON.stringify({ id: i, method, params }));
      setTimeout(() => reject(new Error(`${method}: no answer`)), 20000);
    });
}

const sha256 = (data) => crypto.createHash("sha256").update(data).digest();
/** The flags and counter of an authenticator data blob. */
const facts = (authData) => ({ rp: authData.subarray(0, 32), up: (authData[32] & 0x01) !== 0, uv: (authData[32] & 0x04) !== 0, be: (authData[32] & 0x08) !== 0, bs: (authData[32] & 0x10) !== 0, at: (authData[32] & 0x40) !== 0, counter: authData.readUInt32BE(33) });

export async function passkeyProbe({ call, targets, connect, evaluate, siteOrigins, sleep, pid }) {
  const base = process.env.THAALI_CHAAVI_BASE;
  if (!base) throw new Error("THAALI_CHAAVI_BASE is not set: the probe needs a debug build pointed at its stand-in vault");
  const upstream = process.env.THAALI_PROBE_CHAAVI ?? null;
  const failures = [];
  const check = (ok, what) => {
    console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
    if (!ok) failures.push(what);
  };
  console.log(`passkey: the vault is ${upstream ? `the Chaavi at ${upstream}, behind the stand-in` : "the stand-in alone"}`);

  // The stand-in vault. Passkeys a Bitwarden client would have made are fixtures; a passkey the app makes is kept here, or in the Chaavi upstream.
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pkcs8 = privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
  const credentialId = crypto.randomBytes(16).toString("base64");
  const userHandle = Buffer.from("probe-user").toString("base64");
  const fixture = (more) => ({ credentialId, rpId: "localhost", privateKey: pkcs8, userHandle, signCount: 0, resident: true, counted: false, ...more });
  // `oldcounted` is what a Chaavi from before `counted` serves for a passkey that counts.
  const fixtures = { good: fixture({}), elsewhere: fixture({ rpId: "elsewhere.test" }), oldcounted: (({ counted, ...rest }) => rest)(fixture({ signCount: 5 })) };
  /** Logins of the stand-in by id: `{ passkey }` once one holds a passkey. */
  const logins = new Map();
  const vaultCalls = [];
  const kept = [];
  let mode = "ok";
  const toUpstream = async (method, path, body) => {
    const res = await fetch(`${upstream}${path}`, { method, headers: { "content-type": "application/json", "x-dadi-actor": "thaali" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text === "" ? null : JSON.parse(text) };
  };
  const serveVault = async (method, path, body) => {
    const read = /^\/v1\/items\/([^/]+)\/passkey$/.exec(path)?.[1];
    if (method === "POST" && read !== undefined) {
      if (fixtures[read]) return { status: 200, body: fixtures[read] };
      if (upstream) return toUpstream(method, path);
      const held = logins.get(read)?.passkey;
      if (!held) return { status: 404, body: { error: { type: "not_found", message: "item not found" } } };
      const served = { ...held, counted: held.signCount > 0 };
      if (held.signCount > 0) held.signCount += 1;
      return { status: 200, body: served };
    }
    if (method === "POST" && path === "/v1/passkeys") {
      if (mode === "outdated") return { status: 404, body: null };
      if (mode === "down") return { status: 500, body: { error: { type: "vault_unreachable", message: "probe: the vault is down" } } };
      if (upstream) {
        const answer = await toUpstream(method, path, body);
        if (answer.status === 201) kept.push({ id: answer.body.id, body });
        return answer;
      }
      const { item, name, ...passkey } = body;
      if ((item === undefined) === (name === undefined)) return { status: 422, body: { error: { type: "invalid_request", message: "give either item or name" } } };
      const id = item ?? crypto.randomUUID();
      if (item !== undefined && !logins.has(item)) return { status: 404, body: { error: { type: "not_found", message: "item not found" } } };
      if (logins.get(id)?.passkey) return { status: 409, body: { error: { type: "conflict", message: "the login already holds a passkey" } } };
      logins.set(id, { ...(logins.get(id) ?? { name }), passkey });
      kept.push({ id, body });
      return { status: 201, body: { id } };
    }
    return { status: 404, body: { error: { type: "not_found", message: "probe: no such route" } } };
  };
  const vault = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      vaultCalls.push(`${req.method} ${req.url}`);
      serveVault(req.method, req.url, raw === "" ? undefined : JSON.parse(raw)).then(
        ({ status, body }) => {
          res.statusCode = status;
          res.setHeader("content-type", "application/json");
          res.end(body === null ? "" : JSON.stringify(body));
        },
        (error) => {
          res.statusCode = 502;
          res.end(JSON.stringify({ error: { type: "probe_upstream", message: String(error) } }));
        },
      );
    });
  });
  await new Promise((resolve, reject) => vault.once("error", reject).listen(Number(new URL(base).port), "127.0.0.1", resolve));
  /** A login without a passkey, in whichever vault is in use; and the passkeys a login lists. */
  const newLogin = async (name) => {
    if (!upstream) {
      const id = crypto.randomUUID();
      logins.set(id, { name });
      return id;
    }
    const made = await toUpstream("POST", "/v1/items", { type: "login", name, login: { username: "probe-person", password: "probe-only-password", uris: [{ uri: "http://localhost" }] } });
    if (made.status !== 201) throw new Error(`the upstream Chaavi made no login: ${made.status}`);
    return made.body.id;
  };
  const passkeysOf = async (id) => (upstream ? (await toUpstream("GET", `/v1/items/${id}`)).body.login.passkeys.map((p) => p.credentialId) : logins.get(id)?.passkey ? [logins.get(id).passkey.credentialId] : []);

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
    const invoke = (command, args) => evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then(() => 'ok', (e) => String(e))`);
    const answer = (request, item) => invoke("browser_passkey", { tab: "pk", request, item: item ?? null });
    const keep = (request, where) => invoke("browser_passkey_make", { tab: "pk", request, keep: where });
    const challengeOf = () => crypto.randomBytes(32);
    /** Starts a request in the page and waits for the app to be asked about it. */
    const asked = async (op, script) => {
      const before = (await events()).length;
      await page(`${script}; 0`);
      return until(10, async () => (await events()).slice(before).find((e) => e.kind === "passkey" && e.op === op));
    };
    const askedToSign = (name, publicKey) => asked("get", `ask(${JSON.stringify(name)}, ${JSON.stringify(publicKey)})`);
    const askedToMake = (name, o) => asked("create", `make(${JSON.stringify(name)}, ${JSON.stringify({ user: Buffer.from("probe-user-1").toString("base64"), userName: "probe-person", ...o, challenge: o.challenge.toString("base64") })})`);
    const passkeyReads = () => vaultCalls.filter((c) => c.endsWith("/passkey")).length;
    const keeps = () => vaultCalls.filter((c) => c === "POST /v1/passkeys").length;
    const rpHash = sha256("localhost");
    /** A sign-in as the site checks it: this origin and challenge, and a signature by `key` over what the engine sent. */
    const verifies = (got, challenge, key) => {
      const [authData, clientData] = [Buffer.from(got.authData, "base64"), Buffer.from(got.clientData, "base64")];
      const client = JSON.parse(clientData.toString("utf8"));
      return client.type === "webauthn.get" && client.origin === origin && Buffer.from(client.challenge, "base64url").equals(challenge) && facts(authData).rp.equals(rpHash) && crypto.verify("sha256", Buffer.concat([authData, sha256(clientData)]), key, Buffer.from(got.signature, "base64"));
    };

    check((await page("PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()")) === false && (await page("PublicKeyCredential.isConditionalMediationAvailable()")) === false, "the page is told there is no platform authenticator and no conditional mediation");

    // ---- Making a passkey ----

    // 1. A new passkey, kept as a new login, then used to sign in.
    const makeChallenge = challengeOf();
    const wanted = await askedToMake("made", { challenge: makeChallenge });
    check(wanted.tab === "pk" && wanted.rp_id === "localhost" && wanted.user_name === "probe-person" && wanted.exclude.length === 0 && wanted.request !== "", `the app is asked to keep a new passkey: ${JSON.stringify(wanted)}`);
    await sleep(1500);
    check((await result("made")) === null && keeps() === 0, "the page's request waits, and nothing is made or kept, while the person is asked");
    const keptAs = await keep(wanted.request, { to: "new", name: "localhost" });
    check(keptAs === "ok", `browser_passkey_make answers ok once the vault has the passkey (${keptAs})`);
    const made = await settled("made");
    check(made.ok === true && made.real === true && made.alg === -7, `navigator.credentials.create resolved with a real PublicKeyCredential (${made.ok ? `ES256, ${made.attachment}` : `${made.error}: ${made.message}`})`);
    if (!made.ok) throw new Error("no passkey was made; the rest of the probe depends on it");
    const first = kept.at(-1);
    check(kept.length === 1 && first.body.name === "localhost" && first.body.item === undefined, "the vault was asked once, for a new login named for the site");
    check(first.body.credentialId === made.id && first.body.rpId === "localhost" && first.body.userName === "probe-person" && first.body.userHandle === Buffer.from("probe-user-1").toString("base64") && first.body.resident === true, "what the vault keeps is the credential the page was given, with its site and account");
    check(crypto.createPrivateKey({ key: Buffer.from(first.body.privateKey, "base64"), format: "der", type: "pkcs8" }).asymmetricKeyDetails?.namedCurve === "prime256v1", "the kept key is an ECDSA P-256 key in PKCS#8");
    const sitePublicKey = crypto.createPublicKey({ key: Buffer.from(made.publicKey, "base64"), format: "der", type: "spki" });
    const kept1 = crypto.createPublicKey(crypto.createPrivateKey({ key: Buffer.from(first.body.privateKey, "base64"), format: "der", type: "pkcs8" })).export({ format: "der", type: "spki" });
    check(kept1.equals(Buffer.from(made.publicKey, "base64")), "the kept private key is the pair of the public key the site was given");
    const madeFacts = facts(Buffer.from(made.authData, "base64"));
    const madeClient = JSON.parse(Buffer.from(made.clientData, "base64").toString("utf8"));
    check(madeClient.type === "webauthn.create" && madeClient.origin === origin && Buffer.from(madeClient.challenge, "base64url").equals(makeChallenge) && madeFacts.rp.equals(rpHash), `the engine bound the new passkey to this origin and challenge (${madeClient.origin})`);
    check(madeFacts.up && madeFacts.uv && madeFacts.be && madeFacts.bs && madeFacts.at, "it is made with user presence, user verification and the backed-up flags");
    check(first.body.signCount === madeFacts.counter, `the vault keeps the counter the site was shown (${madeFacts.counter})`);
    console.log(`passkey: a new passkey registers with counter ${madeFacts.counter}`);

    let last = madeFacts.counter;
    for (const round of ["first", "second"]) {
      const challenge = challengeOf();
      const signIn = await askedToSign(`made-${round}`, { challenge: challenge.toString("base64"), rpId: "localhost", allow: [made.id] });
      const used = await answer(signIn.request, first.id);
      const got = await settled(`made-${round}`);
      check(used === "ok" && got.ok === true && got.id === made.id, `${round} sign-in with the new passkey: the page got an assertion for it (${used}, ${got.ok ? "ok" : got.error})`);
      if (!got.ok) continue;
      check(verifies(got, challenge, sitePublicKey), `${round} sign-in verifies against the public key the site kept when the passkey was made`);
      const now = facts(Buffer.from(got.authData, "base64"));
      check(now.counter > last && now.up && now.uv && now.be && now.bs, `${round} sign-in signs a higher counter than the site last saw (${last} -> ${now.counter}), with the same flags`);
      last = now.counter;
    }

    // 2. A passkey joins a login that has none; a login that holds one keeps it.
    const home = await newLogin("Probe home");
    const second = await askedToMake("joined", { challenge: challengeOf(), user: Buffer.from("probe-user-2").toString("base64") });
    const joinedAs = await keep(second.request, { to: "item", item: home });
    const joined = await settled("joined");
    check(joinedAs === "ok" && joined.ok === true && kept.at(-1).body.item === home && (await passkeysOf(home)).join() === joined.id, `a passkey is kept on a login that had none (${joinedAs})`);
    const third = await askedToMake("replaced", { challenge: challengeOf(), user: Buffer.from("probe-user-3").toString("base64") });
    const replacedAs = await keep(third.request, { to: "item", item: home });
    const replaced = await settled("replaced");
    check(replacedAs.startsWith("conflict") && replaced.ok === false && replaced.error === "NotAllowedError", `a login that holds a passkey refuses another, and the page's request fails (${replacedAs.split(":")[0]}, ${replaced.error})`);
    check((await passkeysOf(home)).join() === joined.id, "the login still holds the passkey it had, and only that one");

    // 3. A passkey the vault did not keep is never handed to the site.
    for (const [name, set, where, code] of [["down", "down", { to: "new", name: "localhost" }, "vault_unreachable"], ["outdated", "outdated", { to: "new", name: "localhost" }, "chaavi_outdated"], ["gone", "ok", { to: "item", item: "00000000-0000-4000-8000-000000000000" }, "not_found"]]) {
      const before = kept.length;
      const again = await askedToMake(name, { challenge: challengeOf() });
      mode = set;
      const said = await keep(again.request, where);
      mode = "ok";
      const end = await settled(name);
      check(said.startsWith(code) && end.ok === false && end.error === "NotAllowedError" && kept.length === before, `${name}: the app says ${code}, the page's request fails with NotAllowedError and no credential reaches the site (${said.split(":")[0]}, ${end.error})`);
    }

    // 4. Not now, and an account the vault already holds a passkey for.
    const keepsBefore = keeps();
    const fourth = await askedToMake("notnow", { challenge: challengeOf() });
    check((await keep(fourth.request, { to: "refuse" })) === "ok" && (await settled("notnow")).error === "NotAllowedError", "Not now refuses the request with NotAllowedError");
    const fifth = await askedToMake("held", { challenge: challengeOf(), exclude: [made.id] });
    check(fifth.exclude.length === 1 && fifth.exclude[0] === made.id, "the app is told which passkeys the site says the account has");
    check((await keep(fifth.request, { to: "held" })) === "ok" && (await settled("held")).error === "InvalidStateError", "an account that already has a passkey here is answered InvalidStateError, as an authenticator answers");
    check(keeps() === keepsBefore, "neither reaches the vault");
    check((await answer(fifth.request, "good")).startsWith("no_pending_passkey"), "an answered request cannot be answered again");

    // ---- Signing in with a passkey a Bitwarden client made ----

    // 5. It signs counter 0 with the backed-up flags, as its other clients do.
    const challenge = challengeOf();
    const sixth = await askedToSign("good", { challenge: challenge.toString("base64"), rpId: "localhost", allow: [credentialId] });
    check(sixth.rp_id === "localhost" && sixth.allow.length === 1 && sixth.allow[0] === credentialId, "the app is asked about a sign-in, with the credential the site accepts");
    check((await answer(sixth.request, "good")) === "ok", "browser_passkey with the item answers ok");
    const got = await settled("good");
    check(got.ok === true && got.real === true && got.id === credentialId && got.userHandle === userHandle && verifies(got, challenge, publicKey), "navigator.credentials.get resolved with a real PublicKeyCredential that verifies against the vault passkey's public key");
    if (got.ok) {
      const now = facts(Buffer.from(got.authData, "base64"));
      check(now.up && now.uv && now.be && now.bs && now.counter === 0, `user presence, user verification and the backed-up flags are set, and the counter is 0 (got ${now.counter})`);
    }
    const once = await askedToSign("again", { challenge: challengeOf().toString("base64"), rpId: "localhost" });
    await answer(once.request, "good");
    const again = await settled("again");
    check(again.ok === true && facts(Buffer.from(again.authData, "base64")).counter === 0, `a second sign-in still signs counter 0 (${again.ok ? "ok" : again.error})`);

    // 6. Not now, and passkeys that do not fit the request.
    const readsBefore = passkeyReads();
    const seventh = await askedToSign("refused", { challenge: challengeOf().toString("base64"), rpId: "localhost" });
    check((await answer(seventh.request)) === "ok" && (await settled("refused")).error === "NotAllowedError" && passkeyReads() === readsBefore, "a refused sign-in rejects with NotAllowedError and the vault is not read");
    for (const [item, code] of [["elsewhere", "passkey_mismatch"], ["oldcounted", "passkey_counter"], ["11111111-1111-4111-8111-111111111111", "chaavi_error"]]) {
      const next = await askedToSign(item, { challenge: challengeOf().toString("base64"), rpId: "localhost" });
      const said = await answer(next.request, item);
      const end = await settled(item);
      check(said.startsWith(code) && end.ok === false && end.error === "NotAllowedError", `${item}: the app says ${code} and the page gets NotAllowedError (${said.split(":")[0]}, ${end.error})`);
    }

    // 7. Refused at once, with nobody asked.
    const quiet = (await events()).length;
    await page(`ask("othersite", ${JSON.stringify({ challenge: challengeOf().toString("base64"), rpId: "elsewhere.test" })}); 0`);
    check((await settled("othersite")).error === "NotAllowedError", "a passkey of another site is refused");
    await page(`ask("conditional", ${JSON.stringify({ challenge: challengeOf().toString("base64"), rpId: "localhost" })}, { mediation: "conditional" }); 0`);
    check((await settled("conditional")).error === "NotAllowedError" && (await events()).length === quiet, "conditional mediation is refused, and neither is asked about");

    // 8. What the engine's authenticator signs for a passkey whose stored counter is 0, loaded the way Nas's helper browser loaded it before
    // (signCount 0, no backed-up flags) and the way it does now (signCount -1, flags set). From this probe's own DevTools session; printed.
    try {
      const send = await session(target);
      for (const [label, signCount, flags] of [["as Nas loaded it before", 0, {}], ["as Nas loads it now", -1, { backupEligibility: true, backupState: true }]]) {
        await send("WebAuthn.enable", { enableUI: false });
        const { authenticatorId } = await send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, ...(signCount === -1 ? { defaultBackupEligibility: true, defaultBackupState: true } : {}) } });
        await send("WebAuthn.addCredential", { authenticatorId, credential: { credentialId, isResidentCredential: true, rpId: "localhost", privateKey: pkcs8, userHandle, signCount, ...flags } });
        const seen = [];
        for (const use of [1, 2]) {
          await page(`native("nas-${signCount}-${use}", 8000, [${JSON.stringify(credentialId)}]); 0`);
          const out = await settled(`nas-${signCount}-${use}`, 15);
          seen.push(out.ok ? facts(Buffer.from(out.authData, "base64")) : out.error);
        }
        await send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
        await send("WebAuthn.disable");
        console.log(`passkey: a stored counter of 0, ${label} (signCount ${signCount}): signs counter ${seen.map((s) => s.counter ?? s).join(", then ")}; backed-up flags BE=${seen[0].be} BS=${seen[0].bs}`);
      }
    } catch (error) {
      console.log(`passkey: Nas's loading not measured: ${error}`);
    }

    // 9. What the engine itself does with a request the app does not answer: measured, never failed on.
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

    // 10. A navigation ends a waiting request, of either kind.
    const leaving = await askedToMake("leaving", { challenge: challengeOf() });
    const seen = (await events()).length;
    await call("browser_control", { tab: "pk", control: { op: "navigate", url: `${origin}/next` } });
    const ended = await until(10, async () => (await events()).slice(seen).find((e) => e.kind === "passkey_ended" && e.tab === "pk")).catch(() => null);
    check(ended !== null, "a navigation tells the app the request is over");
    await sleep(500);
    check((await keep(leaving.request, { to: "new", name: "localhost" })).startsWith("no_pending_passkey"), "and its request can no longer be answered");

    check(kept.length === 2, `the vault keeps exactly the passkeys that were made and saved (${kept.length})`);
  } finally {
    vault.close();
    site.close();
  }
  if (failures.length > 0) throw new Error(`passkey probe: ${failures.length} failed: ${failures.join("; ")}`);
}

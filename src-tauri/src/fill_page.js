// Chaavi fill, the page-side half (`chaavi_fill.rs`): one script for every item type. It runs once, leaves no globals, never submits and
// answers with field names only.
// `host` is the site the person was shown: the script refuses unless the page is still on it (or a subdomain of it), and refuses a page
// that is not served over https. `type` is the Chaavi item type and `values` a flat object of strings to write, keyed as Chaavi names them.
// With `values` null nothing is written and the answer names the fields the page has for that type (`wants`), so only those are read from
// Chaavi. With `type` null the answer names the item types the page has fields for (`has`).
// `custom` holds the names of the item's custom fields: each fills the field of the page that carries exactly its name.
// Fields are found in the page, its open shadow roots and its frames of the same origin (a frame of another origin is out of reach).
(() => {
  const host = __HOST__, type = __TYPE__, values = __VALUES__, custom = __CUSTOM__;
  const page = location.hostname;
  if (location.protocol !== "https:" && page !== "localhost" && page !== "127.0.0.1") return JSON.stringify({ error: "insecure_page" });
  if (host !== null && page !== host && !page.endsWith("." + host)) return JSON.stringify({ error: "origin_changed" });

  const TEXT = ["text", "email", "tel", "search", "number", "url", "password", "date", "month", ""];
  const view = (el) => el.ownerDocument.defaultView || window;
  const kindOf = (el) => (el.tagName === "INPUT" ? (el.getAttribute("type") || "").toLowerCase() : el.tagName.toLowerCase());
  const writable = (el) => {
    if (el.tagName === "INPUT" && !TEXT.includes(kindOf(el))) return false;
    const r = el.getBoundingClientRect();
    const s = view(el).getComputedStyle(el);
    return r.width > 4 && r.height > 4 && s.visibility !== "hidden" && s.display !== "none" && !el.disabled && !el.readOnly;
  };
  const collect = (root, out) => {
    for (const el of root.querySelectorAll("input,select,textarea")) out.push(el);
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) collect(el.shadowRoot, out);
      if (el.tagName === "IFRAME") { try { if (el.contentDocument) collect(el.contentDocument, out); } catch (e) { /* another origin */ } }
    }
    return out;
  };
  // What a field says it is: its autocomplete tokens, and its type where the type alone says it.
  const tokens = (el) => [...(el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/), "type:" + kindOf(el)];
  const labelOf = (el) => { try { return el.labels && el.labels[0] ? el.labels[0].textContent : ""; } catch (e) { return ""; } };
  // What a field reads like: its name, id, label and placeholder as plain words (`card_number` and `card-number` both read "card number").
  const hint = (el) => [el.name, el.id, el.getAttribute("aria-label"), el.placeholder, labelOf(el)].join(" ").toLowerCase().replace(/[_\-.\[\]()]+/g, " ");
  const says = (re, not) => (h) => re.test(h) && !(not && not.test(h));

  // Each row: the Chaavi field, the autocomplete tokens that name it, and what its name, label or placeholder reads like when the page names none.
  const PERSON = [
    ["firstName", ["given-name"], says(/first.?name|given.?name|fname|forename/)],
    ["middleName", ["additional-name"], says(/middle.?(name|initial)|mname/)],
    ["lastName", ["family-name"], says(/last.?name|family.?name|surname|lname/)],
    ["fullName", ["name"], says(/full.?name|your.?name|\bname\b/, /first|last|given|family|middle|sur|user|login|company|business|organi[sz]ation|card|bank|account|file|nick|domain|host|project|display/)],
  ];
  const BORN = ["dateOfBirth", ["bday"], says(/birth|\bdob\b/, /place|city|country/)];
  const ISSUED = [
    ["expirationDate", [], says(/expir|valid.?(until|thru|to)/)],
    ["issueDate", [], says(/issue.?date|date.?of.?issue|issued/)],
  ];
  const TABLES = {
    card: [
      ["number", ["cc-number"], says(/card.?(number|no|num)|cc.?num|\bpan\b/)],
      ["cardholderName", ["cc-name"], says(/card.?holder|name.?on.?card|cc.?name|card.?name/)],
      ["code", ["cc-csc"], says(/cvv|cvc|csc|security.?code|card.?code/)],
      ["expiry", ["cc-exp"], (h) => /mm.{0,3}yy/.test(h) || (/expir|exp.?date|\bexp\b|valid.?(thru|until)/.test(h) && !/month|year/.test(h))],
      ["expMonth", ["cc-exp-month"], says(/month|\bmm\b/, /year|yy/)],
      ["expYear", ["cc-exp-year"], says(/year|\byy(yy)?\b/, /month|\bmm\b/)],
      ["brand", ["cc-type"], says(/card.?(type|brand)/)],
    ],
    identity: [
      ...PERSON,
      ["title", ["honorific-prefix"], says(/\btitle\b|prefix|salutation/, /job|page|post/)],
      ["company", ["organization"], says(/company|organi[sz]ation|employer|business.?name/)],
      ["email", ["email", "type:email"], says(/e.?mail/)],
      ["phone", ["tel", "tel-national", "type:tel"], says(/phone|mobile|\btel\b|\bcell\b/)],
      ["address1", ["address-line1", "street-address"], says(/address.?(line)?.?1|addr1|street|\baddress\b/, /e.?mail|\bip\b|web|url|address.?(line)?.?[23]/)],
      ["address2", ["address-line2"], says(/address.?(line)?.?2|addr2|\bapt\b|apartment|suite|\bunit\b/)],
      ["address3", ["address-line3"], says(/address.?(line)?.?3|addr3/)],
      ["city", ["address-level2"], says(/city|town|locality|suburb/)],
      ["state", ["address-level1"], says(/\bstate\b|province|region|county/)],
      ["postalCode", ["postal-code"], says(/zip|postal|post.?code/)],
      ["country", ["country", "country-name"], says(/country/)],
      ["username", ["username"], says(/user.?name|user.?id|\blogin\b/)],
      ["ssn", [], says(/\bssn\b|social.?security/)],
      ["passportNumber", [], says(/passport/)],
      ["licenseNumber", [], says(/licen[sc]e/)],
    ],
    bankAccount: [
      ["nameOnAccount", [], says(/account.?(holder|name)|name.?on.?account|holder.?name|beneficiary.?name/)],
      ["routingNumber", [], says(/routing|\baba\b|sort.?code|\bbsb\b/)],
      ["iban", [], says(/iban/)],
      ["swiftCode", [], says(/swift|\bbic\b/)],
      ["accountType", [], says(/account.?type/)],
      ["accountNumber", [], says(/account.?(number|no|num|#)|acct|\baccount\b/, /name|holder|type|routing|e.?mail|user/)],
      ["bankName", [], says(/bank.?name|\bbank\b/, /account|routing|code/)],
      ["branchNumber", [], says(/branch|transit/)],
    ],
    driversLicense: [
      ...PERSON,
      BORN,
      ["licenseNumber", [], says(/licen[sc]e|\bdl\b/, /state|country|class|expir|issue|plate/)],
      ["licenseClass", [], says(/class/)],
      ...ISSUED,
      ["issuingState", ["address-level1"], says(/\bstate\b|province/)],
      ["issuingCountry", ["country", "country-name"], says(/country/)],
    ],
    passport: [
      ...PERSON,
      ["birthPlace", [], says(/place.?of.?birth|birth.?place/)],
      BORN,
      ["passportNumber", [], says(/passport/, /country|expir|issue|type|authority/)],
      ["nationalIdentificationNumber", [], says(/national.?id|personal.?(id|number)/)],
      ["nationality", [], says(/nationality|citizen/)],
      ["sex", ["sex"], says(/\bsex\b|gender/)],
      ...ISSUED,
      ["issuingAuthority", [], says(/authority/)],
      ["issuingCountry", ["country", "country-name"], says(/country|issuing.?state/)],
    ],
  };
  const NAMED = new Set(Object.values(TABLES).flat().flatMap((row) => row[1]).filter((t) => !t.startsWith("type:")));
  // A field the page itself names (autocomplete) is taken only for what it is named.
  const declared = (el) => tokens(el).some((t) => NAMED.has(t));
  const CODE = says(/otp|one.?time|2fa|two.?factor|totp|verif|authenticat|passcode|security.?code|\bcode\b/, /zip|postal|promo|coupon|country|area|invite|referral|gift|discount|voucher/);
  const plain = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  // The field that has the keyboard, for an item that is one piece of text (a note, a public key); else the page's only text area.
  const focused = (inputs) => {
    let el = document.activeElement;
    for (;;) {
      if (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
      else if (el && el.tagName === "IFRAME") { try { el = el.contentDocument.activeElement; } catch (e) { el = null; } }
      else break;
    }
    if (el && inputs.includes(el) && (el.tagName === "TEXTAREA" || ["text", "search", "url", ""].includes(kindOf(el)))) return el;
    const areas = inputs.filter((a) => a.tagName === "TEXTAREA");
    return areas.length === 1 ? areas[0] : null;
  };

  /** The page's fields for an item of type `kind`, as [Chaavi field, element], each element once. */
  const find = (kind) => {
    const inputs = collect(document, []).filter(writable);
    const taken = new Set();
    const found = [];
    const take = (key, el) => { if (el && !taken.has(el)) { taken.add(el); found.push([key, el]); } };
    const free = (test) => inputs.find((el) => !taken.has(el) && test(el));
    if (kind === "login") {
      const form = (__LOGIN_FORM__)(document);
      take("username", form.user && !form.user.readOnly ? form.user : null);
      take("password", form.password || form.current || form.fresh[0] || null);
      take("code", free((el) => tokens(el).includes("one-time-code")) || free((el) => ["text", "tel", "number", ""].includes(kindOf(el)) && !declared(el) && CODE(hint(el))));
    } else if (kind === "note") {
      take("notes", focused(inputs));
    } else if (kind === "sshKey") {
      take("publicKey", focused(inputs));
    } else {
      const rows = TABLES[kind] || [];
      const at = new Map();
      for (const [key, named] of rows) { const el = free((e) => named.some((t) => tokens(e).includes(t))); if (el) { taken.add(el); at.set(key, el); } }
      for (const [key, , reads] of rows) { if (at.has(key)) continue; const el = free((e) => !declared(e) && reads(hint(e))); if (el) { taken.add(el); at.set(key, el); } }
      // Separate month and year fields are filled as they are; one field for both only without them.
      if (at.has("expMonth") && at.has("expYear")) at.delete("expiry");
      else if (at.has("expiry")) { at.delete("expMonth"); at.delete("expYear"); }
      for (const [key] of rows) if (at.has(key)) found.push([key, at.get(key)]);
    }
    for (const name of custom) {
      const want = plain(name);
      take("custom:" + name, want === "" ? null : free((el) => [el.name, el.id, el.getAttribute("aria-label"), labelOf(el)].some((said) => plain(said) === want)));
    }
    return found;
  };

  if (type === null) {
    const keys = (kind) => find(kind).map(([key]) => key);
    const has = [];
    if (keys("login").length > 0) has.push("login");
    if (keys("card").includes("number")) has.push("card");
    if (keys("identity").filter((key) => ["firstName", "lastName", "fullName", "phone", "address1", "city", "state", "postalCode", "country"].includes(key)).length >= 2) has.push("identity");
    if (keys("bankAccount").some((key) => ["accountNumber", "iban", "routingNumber"].includes(key))) has.push("bankAccount");
    if (keys("driversLicense").includes("licenseNumber")) has.push("driversLicense");
    if (keys("passport").includes("passportNumber")) has.push("passport");
    return JSON.stringify({ has });
  }

  const found = find(type);
  if (values === null) return JSON.stringify({ wants: found.map(([key]) => key) });

  // What Chaavi keeps under other names, or in parts, as the page asks for it.
  const v = Object.assign({}, values);
  if (type === "passport") { v.firstName = v.givenName; v.lastName = v.surname; }
  if (!v.fullName) v.fullName = [v.firstName, v.middleName, v.lastName].filter(Boolean).join(" ");
  const two = (n) => (String(n).length === 1 ? "0" + n : String(n));

  // The option of a list that stands for `value`: the same value or words, the same number (08 for 8, 27 for 2027), or words that begin with it.
  const choose = (el, value) => {
    const want = String(value).trim().toLowerCase();
    const num = /^\d+$/.test(want) ? parseInt(want, 10) : null;
    const same = (t) => String(t).trim().toLowerCase() === want;
    const numeric = (t) => { const m = /^\d+/.exec(String(t).trim()); return num !== null && m !== null && (parseInt(m[0], 10) === num || (m[0].length === 2 && want.length === 4 && want.slice(-2) === m[0])); };
    const options = [...el.options];
    return options.find((o) => same(o.value) || same(o.text)) || options.find((o) => numeric(o.value) || numeric(o.text)) || (want.length > 2 ? options.find((o) => String(o.text).trim().toLowerCase().startsWith(want)) : null) || null;
  };
  const set = (el, value) => {
    const win = view(el);
    if (el.tagName === "SELECT") {
      const option = choose(el, value);
      if (!option) return false;
      value = option.value;
    } else if (el.maxLength === 2 && /^\d{4}$/.test(value)) {
      value = value.slice(-2);
    }
    const proto = el.tagName === "SELECT" ? win.HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new win.Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new win.Event("change", { bubbles: true, composed: true }));
    return true;
  };
  const filled = [], skipped = [];
  for (const [key, el] of found) {
    let value = v[key];
    if (key === "expiry") value = v.expMonth && v.expYear ? (kindOf(el) === "month" ? v.expYear + "-" + two(v.expMonth) : two(v.expMonth) + "/" + String(v.expYear).slice(-2)) : "";
    if (key === "expMonth" && value && el.tagName !== "SELECT") value = two(value);
    if (typeof value === "string" && value !== "" && set(el, value)) filled.push(key); else skipped.push(key);
  }
  return JSON.stringify({ filled, skipped });
})()

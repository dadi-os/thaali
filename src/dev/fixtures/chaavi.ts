import type { ChaaviLastUsed, ChaaviFolder, ChaaviHealth, ChaaviItem, ChaaviTotp } from "../../types/chaavi";
import type { Scenario } from "../scenario";
import { ago, DAY, HOUR } from "./time";

const FOLDERS: ChaaviFolder[] = [
  { id: "f0000000-0000-4000-8000-000000000001", name: "Development" },
  { id: "f0000000-0000-4000-8000-000000000002", name: "Development/dadi" },
  { id: "f0000000-0000-4000-8000-000000000003", name: "Banking" },
  { id: "f0000000-0000-4000-8000-000000000004", name: "School" },
];

function id(n: number): string {
  return `c0000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;
}

/** When and by whom the first logins were last used; the rest have never been used. */
const LAST_USED: Record<number, ChaaviLastUsed> = {
  1: { at: ago(2 * HOUR), by: "browser-helper:b1", how: "login" },
  2: { at: ago(3 * DAY), by: "thaali", how: "totp" },
  3: { at: ago(130 * DAY), by: "terminal-helper:t2", how: "secret" },
  4: { at: ago(20 * DAY), by: "khisso", how: "autofill" },
};

function login(n: number, name: string, host: string, extra: { folder?: number; totp?: boolean; passkey?: boolean; favorite?: boolean } = {}): ChaaviItem {
  return {
    id: id(n),
    name,
    type: "login",
    folderId: extra.folder === undefined ? null : FOLDERS[extra.folder]!.id,
    favorite: extra.favorite ?? false,
    hasNotes: false,
    fields: [],
    revisionDate: ago(n * DAY),
    lastUsed: LAST_USED[n] ?? null,
    login: {
      username: "ankur@example.test",
      uris: [{ uri: host, match: "default" }],
      hasPassword: true,
      hasTotp: extra.totp ?? false,
      passkeys: extra.passkey ? [{ credentialId: btoa(`passkey-${n}`), rpId: host, userName: "ankur@example.test", creationDate: ago(40 * DAY) }] : [],
    },
  };
}

/** Chaavi `GET /v1/folders`. */
export function folders(scenario: Scenario): ChaaviFolder[] {
  return scenario === "empty" ? [] : FOLDERS;
}

/** Chaavi `GET /v1/items`. */
export function items(scenario: Scenario): ChaaviItem[] {
  if (scenario === "empty") {
    return [];
  }
  const base: ChaaviItem[] = [
    login(1, "Apple", "apple.com", { favorite: true }),
    login(2, "GitHub", "github.com", { folder: 0, totp: true, passkey: true, favorite: true }),
    login(3, "Northwind careers", "careers.northwind.example", { folder: 3 }),
    login(4, "Okta", "msu.okta.example", { folder: 3, passkey: true }),
    login(5, scenario === "long" ? "A login whose name is as long as the ones people paste in from a password manager export" : "Cloudflare", "dash.cloudflare.example", { folder: 1, totp: true }),
    {
      id: id(6),
      name: "Checking account",
      type: "bankAccount",
      folderId: FOLDERS[2]!.id,
      favorite: false,
      hasNotes: true,
      fields: [{ name: "Online banking", type: "text", value: "bank.example/login" }, { name: "Security answer", type: "hidden", hasValue: true }],
      revisionDate: ago(6 * DAY), lastUsed: null,
      bankAccount: { bankName: "Example Bank", nameOnAccount: "Ankur Sample", accountType: "checking", routingNumber: "000000000", branchNumber: null, swiftCode: null, bankContactPhone: null, hasAccountNumber: true, hasIban: false, hasPin: true },
    },
    { id: id(7), name: "Wi-Fi at home", type: "note", folderId: null, favorite: false, hasNotes: true, fields: [], revisionDate: ago(30 * DAY), lastUsed: null },
    { id: id(8), name: "Visa ending 4242", type: "card", folderId: FOLDERS[2]!.id, favorite: false, hasNotes: false, fields: [], revisionDate: ago(9 * DAY), lastUsed: null, card: { cardholderName: "Ankur Sample", brand: "Visa", expMonth: "8", expYear: "2029", hasNumber: true, hasCode: true } },
    { id: id(9), name: "Personal details", type: "identity", folderId: null, favorite: false, hasNotes: false, fields: [], revisionDate: ago(12 * DAY), lastUsed: null, identity: { title: null, firstName: "Ankur", middleName: null, lastName: "Sample", address1: null, address2: null, address3: null, city: null, state: null, postalCode: null, country: null, company: null, email: "ankur@example.test", phone: null, username: null, hasSsn: false, hasPassportNumber: false, hasLicenseNumber: false } },
    { id: id(10), name: "Dadi box deploy key", type: "sshKey", folderId: FOLDERS[0]!.id, favorite: false, hasNotes: false, fields: [], revisionDate: ago(20 * DAY), lastUsed: null, sshKey: { publicKey: "ssh-ed25519 AAAAC3Nza example", keyFingerprint: "SHA256:example", hasPrivateKey: true } },
    { id: id(11), name: "Michigan driver's license", type: "driversLicense", folderId: null, favorite: false, hasNotes: false, fields: [], revisionDate: ago(40 * DAY), lastUsed: null, driversLicense: { firstName: "Ankur", middleName: null, lastName: "Sample", dateOfBirth: null, issuingCountry: "US", issuingState: "MI", issueDate: null, expirationDate: null, issuingAuthority: null, licenseClass: "O", hasLicenseNumber: true } },
    { id: id(12), name: "US passport", type: "passport", folderId: null, favorite: false, hasNotes: false, fields: [], revisionDate: ago(50 * DAY), lastUsed: null, passport: { surname: "Sample", givenName: "Ankur", dateOfBirth: null, sex: null, birthPlace: null, nationality: "US", issuingCountry: "US", passportType: "P", issuingAuthority: null, issueDate: null, expirationDate: null, hasPassportNumber: true, hasNationalIdentificationNumber: false } },
  ];
  if (scenario !== "many") {
    return base;
  }
  return Array.from({ length: 120 }, (_, i) => login(100 + i, `Service ${i + 1}`, `service-${i + 1}.example.test`, { folder: i % 4 }));
}

/** Chaavi `GET /health`. */
export function health(): ChaaviHealth {
  return { status: "ok", vault: "ready" };
}

/** Chaavi `POST /v1/items/:id/totp`. */
export function totp(): ChaaviTotp {
  return { code: "482 913", period: 30, remaining: 19 };
}

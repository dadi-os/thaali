import { draftFromItem, emptyDraft, retype } from "../../features/chaavi/draft";
import { ItemForm } from "../../features/chaavi/ItemForm";
import { ConfirmDialog } from "../../shared/overlay/ConfirmDialog";
import type { ChaaviItem, ChaaviItemType } from "../../types/chaavi";
import { folders } from "../fixtures/chaavi";
import { CASES } from "./cases";

/** The vault's overlays over a window of the design's size: the new-item sheet as it opens and the delete question for GitHub. */

const noop = () => undefined;

/** A window the overlay covers, as the page the overlay sits in would be. */
function Window({ children }: { children: React.ReactNode }) {
  return <div style={{ position: "relative", display: "flex", width: 1440, height: 900, background: "var(--bone)" }}>{children}</div>;
}

/** The item form at the detail pane's size. */
function Pane({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", width: 620, height: 820, padding: 24, background: "var(--bone)" }}>{children}</div>;
}

CASES["chaavi.sheet.login"] = () => (
  <Pane>
    <ItemForm mode="create" initial={emptyDraft("login", null)} itemId={null} folders={folders("normal")} pending={false} onClose={noop} onSubmit={noop} />
  </Pane>
);

CASES["chaavi.dialog.delete"] = () => (
  <Window>
    <ConfirmDialog open title="Delete GitHub?" detail="It moves to the vault’s trash on every device." confirmLabel="Delete" onCancel={noop} onConfirm={noop} />
  </Window>
);

/** A new item of `type` in the sheet, as it opens. */
function createSheet(type: ChaaviItemType) {
  CASES[`chaavi.sheet.${type}`] = () => (
    <Pane>
      <ItemForm mode="create" initial={retype(emptyDraft("login", null), type)} itemId={null} folders={folders("normal")} pending={false} onClose={noop} onSubmit={noop} />
    </Pane>
  );
}
for (const type of ["card", "identity", "sshKey", "bankAccount", "driversLicense", "passport"] as const) {
  createSheet(type);
}

/** A login with two websites, an authenticator key, a note and a custom field of each kind, edited. */
const FULL_LOGIN: ChaaviItem = {
  id: "full",
  name: "GitHub",
  type: "login",
  folderId: folders("normal")[0]!.id,
  favorite: false,
  hasNotes: true,
  fields: [
    { type: "text", name: "Recovery email", value: "ankur@example.test" },
    { type: "hidden", name: "Recovery code", hasValue: true },
    { type: "boolean", name: "Security key", value: true },
    { type: "linked", name: "Primary", linkedTo: "username" },
  ],
  revisionDate: null, lastUsed: null,
  login: {
    username: "octocat@example.test",
    uris: [
      { uri: "github.com", match: "default" },
      { uri: "gist.github.com", match: "host" },
    ],
    hasPassword: true,
    hasTotp: true,
    passkeys: [],
  },
};

CASES["chaavi.sheet.edit.login"] = () => (
  <Pane>
    <ItemForm mode="edit" initial={draftFromItem(FULL_LOGIN)} itemId={FULL_LOGIN.id} folders={folders("normal")} pending={false} onClose={noop} onSubmit={noop} />
  </Pane>
);


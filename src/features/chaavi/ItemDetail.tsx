import { useEffect, useRef, useState, type ReactNode } from "react";
import { chaavi } from "../../shared/api";
import { Button, IconButton } from "../../shared/ui/Button";
import { Card } from "../../shared/ui/Card";
import { Field } from "../../shared/ui/Field";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { Breadcrumb, type BreadcrumbItem } from "../../shared/ui/Breadcrumb";
import { AskTwiceButton } from "../../shared/ui/AskTwiceButton";
import { Truncate } from "../../shared/ui/Truncate";
import { copyText } from "../../shared/desktop/clipboard";
import { confirmOwner } from "../../shared/desktop/owner";
import { openExternal } from "../../shared/desktop/open";
import { formatClock, formatDay } from "../../shared/lib/ux/time";
import { logLine } from "../../shared/lib/log";
import { pushToast } from "../../contexts/toasts";
import type { ChaaviFolder, ChaaviItem, ChaaviReveal, ChaaviTotp } from "../../types/chaavi";
import { copySecret } from "./clipboard";
import { FLAT_FIELDS, flatData, fullName, hasKey, isFlatType, LINK_TARGETS, TYPE_META, websiteUrl, type VaultScope } from "./draft";
import { ItemTile } from "./ItemList";
import { isStale, usedExact, usedLine } from "./usage";
import { FOLDER_SEP } from "./folders";

/** How long a row says it was copied, in ms. */
const COPIED_MS = 4_000;

/** What a copied secret's row says in place of its value. */
const COPIED_NOTE = "Copied · clears from the clipboard in 30 s";

/** One row of an item, from its public data. A secret never carries its value: it is asked for when the row is revealed or copied. */
type Field =
  | { kind: "plain"; key: string; label: string; value: string; mono?: boolean; copy?: boolean; open?: boolean; note?: string }
  | { kind: "secret"; key: string; label: string; mask: string; request: ChaaviReveal; mono?: boolean; multiline?: boolean; copy?: boolean }
  | { kind: "totp" };

/** A plain row, left out when the item holds nothing for it. */
function plain(key: string, label: string, value: string | null, options: Partial<Extract<Field, { kind: "plain" }>> = {}): Field[] {
  return value === null || value === "" ? [] : [{ kind: "plain", key, label, value, ...options }];
}

/** A secret row, left out when the item holds no such secret. */
function secret(has: boolean, key: string, label: string, request: ChaaviReveal, options: Partial<Extract<Field, { kind: "secret" }>> = {}): Field[] {
  return has ? [{ kind: "secret", key, label, mask: "••••••••", request, mono: true, ...options }] : [];
}

/** An identity's address, one line. */
function identityAddress(item: Extract<ChaaviItem, { type: "identity" }>): string | null {
  const id = item.identity;
  const locality = [id.city, [id.state, id.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const parts = [id.address1, id.address2, id.address3, locality, id.country].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(", ") : null;
}

/** The rows an item draws, in order. */
function fieldsOf(item: ChaaviItem): Field[] {
  const fields: Field[] = [];
  if (item.type === "login") {
    const login = item.login;
    fields.push(...plain("username", "Username", login.username));
    fields.push(...secret(login.hasPassword, "password", "Password", { field: "password" }, { mask: "••••••••••••" }));
    login.uris.forEach((entry, i) => fields.push(...plain(`uri-${i}`, i === 0 ? "Website" : `Website ${i + 1}`, entry.uri, { copy: false, open: true })));
    if (login.hasTotp) {
      fields.push({ kind: "totp" });
    }
    login.passkeys.forEach((passkey, i) =>
      fields.push(
        ...plain(`passkey-${i}`, "Passkey", passkey.userName === null ? passkey.rpId : `${passkey.rpId} · ${passkey.userName}`, {
          copy: false,
          ...(passkey.creationDate === null ? {} : { note: `Created ${formatDay(passkey.creationDate)}` }),
        }),
      ),
    );
  }
  if (item.type === "card") {
    const card = item.card;
    fields.push(...plain("cardholder", "Cardholder", card.cardholderName), ...plain("brand", "Brand", card.brand));
    fields.push(...secret(card.hasNumber, "number", "Number", { field: "number" }, { mask: "•••• •••• •••• ••••" }));
    fields.push(...plain("expires", "Expires", card.expMonth && card.expYear ? `${card.expMonth.padStart(2, "0")} / ${card.expYear}` : null, { mono: true }));
    fields.push(...secret(card.hasCode, "code", "Security code", { field: "code" }, { mask: "•••" }));
  }
  if (item.type === "identity") {
    const id = item.identity;
    fields.push(...plain("name", "Name", [id.title, fullName(item)].filter(Boolean).join(" ") || null), ...plain("company", "Company", id.company), ...plain("email", "Email", id.email));
    fields.push(...plain("phone", "Phone", id.phone, { mono: true }), ...plain("username", "Username", id.username), ...plain("address", "Address", identityAddress(item)));
    fields.push(...secret(id.hasSsn, "ssn", "Social Security number", { field: "ssn" }, { mask: "•••-••-••••" }));
    fields.push(...secret(id.hasPassportNumber, "passport", "Passport number", { field: "passportNumber" }));
    fields.push(...secret(id.hasLicenseNumber, "license", "License number", { field: "licenseNumber" }));
  }
  if (item.type === "sshKey") {
    fields.push(...plain("public", "Public key", item.sshKey.publicKey, { mono: true }), ...plain("fingerprint", "Fingerprint", item.sshKey.keyFingerprint, { mono: true }));
    fields.push(...secret(item.sshKey.hasPrivateKey, "private", "Private key", { field: "privateKey" }, { multiline: true }));
  }
  const flat = flatData(item);
  if (flat !== null && isFlatType(item.type)) {
    for (const field of FLAT_FIELDS[item.type].text) {
      const value = flat[field.key];
      fields.push(...plain(field.key, field.label, typeof value === "string" ? value : null, { mono: field.key === "routingNumber", copy: field.key !== "accountType" }));
    }
    for (const field of FLAT_FIELDS[item.type].secret) {
      fields.push(...secret(flat[hasKey(field.key)] === true, field.key, field.label, { field: field.key }, { mask: field.key === "pin" ? "••••" : "••••••••" }));
    }
  }
  item.fields.forEach((field, i) => {
    const key = `field-${i}`;
    if (field.type === "text") {
      fields.push(...plain(key, field.name, field.value));
    } else if (field.type === "hidden") {
      fields.push(...secret(field.hasValue, key, field.name, { field: "custom", name: field.name }));
    } else if (field.type === "boolean") {
      fields.push(...plain(key, field.name, field.value ? "Yes" : "No", { copy: false }));
    } else {
      const target = LINK_TARGETS[item.type].find((entry) => entry.id === field.linkedTo);
      fields.push(...plain(key, field.name, `Linked to ${target ? target.label : field.linkedTo}`, { copy: false }));
    }
  });
  if (item.hasNotes) {
    fields.push({ kind: "secret", key: "notes", label: "Notes", mask: "Hidden until you reveal them", request: { field: "notes" }, copy: false, multiline: true });
  }
  return fields;
}

/** Shows a failure as a toast, since a reveal or a copy that did not happen is something to know. */
function reportFailure(title: string, err: unknown): void {
  pushToast({ key: `chaavi-${title}`, tone: "error", title, body: err instanceof Error ? err.message : String(err) });
}

/** Which row was just copied, for {@link COPIED_MS}, and the call that says one was. */
function useCopied(): [string | null, (key: string) => void] {
  const [key, setKey] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    key,
    (next) => {
      window.clearTimeout(timer.current);
      setKey(next);
      timer.current = window.setTimeout(() => setKey(null), COPIED_MS);
    },
  ];
}

/** A code split in the middle, as it is read out: `482913` as `482 913`. */
function spacedCode(code: string): string {
  const digits = code.replace(/\s+/g, "");
  const half = Math.ceil(digits.length / 2);
  return `${digits.slice(0, half)} ${digits.slice(half)}`;
}

type FieldRowProps = {
  label: string;
  /** What the row reads: the value, or the mask of a secret not shown. */
  value: string;
  mono?: boolean;
  /** The value may run over several lines, as a note does once shown. */
  multiline?: boolean;
  /** Drawn before the controls, such as the one-time code's countdown or a passkey's date. */
  extra?: ReactNode;
  /** The eye: set when the row holds a secret. */
  reveal?: { shown: boolean; pending: boolean; onToggle: () => void };
  /** The copy control: unset when the row cannot be copied. */
  onCopy?: () => void;
  /** The value was just copied: the copy control shows a check. */
  copied?: boolean;
  /** Carried by the website row's open control. */
  onOpen?: () => void;
};

/** One field of an item: its name over its value, with the controls the field has. */
function FieldRow({ label, value, mono = false, multiline = false, extra, reveal, onCopy, copied = false, onOpen }: FieldRowProps) {
  const name = label.toLowerCase();
  const context = useContextActions(() => [
    ...(onCopy ? [{ id: "copy", label: `Copy ${name}`, icon: "copy" as const, quick: true, run: onCopy }] : []),
    ...(reveal ? [{ id: "reveal", label: `${reveal.shown ? "Hide" : "Reveal"} ${name}`, icon: "eye" as const, quick: true, disabledReason: reveal.pending ? "Working" : undefined, run: reveal.onToggle }] : []),
    ...(onOpen ? [{ id: "open", label: "Open website", icon: "link" as const, run: onOpen }] : []),
  ]);
  const controls = (
    <>
      {extra}
      {onOpen ? <IconButton icon="link" label="Open website" onClick={onOpen} /> : null}
      {reveal ? <IconButton icon="eye" label={`${reveal.shown ? "Hide" : "Reveal"} ${name}`} selected={reveal.shown ? true : undefined} disabled={reveal.pending || undefined} onClick={reveal.onToggle} /> : null}
      {onCopy ? <IconButton icon={copied ? "check" : "copy"} label={copied ? "Copied" : `Copy ${name}`} onClick={onCopy} /> : null}
    </>
  );
  return (
    <div {...context}>
      <Field label={label} tall={multiline} extra={controls}>
        {multiline ? (
          <span data-selectable className="min-w-0 flex-1 text-[15px] leading-5 break-words whitespace-pre-wrap">
            {value}
          </span>
        ) : (
          <Truncate selectable text={value} className={mono ? `flex-1 font-numeric text-[14px] ${value.includes("•") ? "tracking-[2px]" : ""}` : "flex-1 text-[15px]"} />
        )}
      </Field>
    </div>
  );
}

type TotpRowProps = {
  itemId: string;
};

/** A login's one-time code: masked until revealed, then live with a ring counting down to the next code, fetched again as it turns over. */
function TotpRow({ itemId }: TotpRowProps) {
  const [totp, setTotp] = useState<(ChaaviTotp & { at: number }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, markCopiedNow] = useCopied();
  const [now, setNow] = useState(() => Date.now());

  const load = () => {
    setLoading(true);
    chaavi
      .getTotp(itemId)
      .then((next) => {
        setTotp({ ...next, at: Date.now() });
        setNow(Date.now());
      })
      .catch((err: unknown) => {
        setTotp(null);
        reportFailure("Couldn't show the one-time code", err);
      })
      .finally(() => setLoading(false));
  };

  const left = totp ? Math.max(0, totp.remaining - Math.floor((now - totp.at) / 1000)) : 0;

  useEffect(() => {
    if (!totp) {
      return undefined;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [totp]);

  useEffect(() => {
    if (totp && left === 0 && !loading) {
      load();
    }
  });

  const circumference = 2 * Math.PI * 11;
  return (
    <FieldRow
      label="One-time code"
      value={copied !== null ? COPIED_NOTE : totp ? spacedCode(totp.code) : "••• •••"}
      mono={copied === null}
      copied={copied !== null}
      extra={
        totp ? (
          <span className="relative size-8 flex-none">
            <svg className="size-8" viewBox="0 0 28 28" aria-hidden="true">
              <circle cx="14" cy="14" r="11" fill="none" className="stroke-sage-active" strokeWidth="3" />
              <circle cx="14" cy="14" r="11" fill="none" className="stroke-sage" strokeWidth="3" strokeLinecap="round" strokeDasharray={circumference.toFixed(1)} strokeDashoffset={(circumference * (1 - left / totp.period)).toFixed(1)} transform="rotate(-90 14 14)" />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums">{left}</span>
          </span>
        ) : undefined
      }
      reveal={{ shown: totp !== null, pending: loading, onToggle: totp ? () => setTotp(null) : load }}
      onCopy={() => {
        (totp ? Promise.resolve(totp.code) : chaavi.getTotp(itemId).then((next) => next.code))
          .then((code) => copySecret(code.replace(/\s+/g, "")))
          .then(() => markCopiedNow("totp"))
          .catch((err: unknown) => reportFailure("Couldn't copy the one-time code", err));
      }}
    />
  );
}

export type ItemDetailProps = {
  item: ChaaviItem;
  folders: ChaaviFolder[];
  /** A favorite or delete change is in flight. */
  busy: boolean;
  onEdit: () => void;
  onToggleFavorite: () => void;
  /** Asks for the delete; the page confirms it. */
  onDelete: () => void;
  /** A step of the item's path was pressed: narrow the list to the whole vault or to that folder. */
  onScope: (scope: VaultScope) => void;
  /** The current time in ms, for the age of the last use. */
  now: number;
};

/**
 * One item, read: its mark, name and kind, then every public field with a copy control and each secret masked until the eye shows
 * it or the copy control copies it unseen, after an owner check. Revealed values live in this component's state only. Give it a
 * `key` of the item's id so a reveal never carries over to the next item.
 */
export function ItemDetail({ item, folders, busy, onEdit, onToggleFavorite, onDelete, onScope, now }: ItemDetailProps) {
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useCopied();

  const folder = folders.find((entry) => entry.id === item.folderId);
  const where: BreadcrumbItem[] = [
    { label: "Vault", icon: "lock", onSelect: () => onScope({ kind: "all" }) },
    ...(folder?.name.split(FOLDER_SEP) ?? []).map((name, index, parts): BreadcrumbItem => ({ label: name, icon: index === 0 ? "folder" : undefined, onSelect: () => onScope({ kind: "folder", path: parts.slice(0, index + 1).join(FOLDER_SEP) }) })),
    { label: TYPE_META[item.type].one },
  ];

  const secretValue = async (request: ChaaviReveal, reason: string): Promise<string> => {
    await confirmOwner(reason);
    return (await chaavi.reveal(item.id, request)).value;
  };

  const toggleReveal = (field: Extract<Field, { kind: "secret" }>) => {
    if (revealed[field.key] !== undefined) {
      setRevealed((current) => {
        const next = { ...current };
        delete next[field.key];
        return next;
      });
      return;
    }
    setPendingKey(field.key);
    secretValue(field.request, `show ${field.label.toLowerCase()} from ${item.name}`)
      .then((value) => setRevealed((current) => ({ ...current, [field.key]: value })))
      .catch((err: unknown) => reportFailure(`Couldn't show ${field.label.toLowerCase()}`, err))
      .finally(() => setPendingKey(null));
  };

  const copySecretField = (field: Extract<Field, { kind: "secret" }>) => {
    (revealed[field.key] !== undefined ? Promise.resolve(revealed[field.key]!) : secretValue(field.request, `copy ${field.label.toLowerCase()} from ${item.name}`))
      .then(async (value) => {
        await copySecret(value);
        if (revealed[field.key] !== undefined) {
          markCopied();
        }
      })
      .then(() => setCopiedKey(field.key))
      .catch((err: unknown) => reportFailure(`Couldn't copy ${field.label.toLowerCase()}`, err));
  };

  /** A copy of a value already on screen never reaches a reveal route, so the vault is told. */
  const markCopied = () => {
    chaavi.markUsed(item.id, "copy").catch((err: unknown) => logLine("warn", `couldn't record the copy of ${item.id}: ${err instanceof Error ? err.message : String(err)}`, "chaavi_mark_used_failed"));
  };

  const copyPlainField = (field: Extract<Field, { kind: "plain" }>) => {
    copyText(field.value)
      .then(() => setCopiedKey(field.key))
      .catch((err: unknown) => reportFailure(`Couldn't copy ${field.label.toLowerCase()}`, err));
  };

  const changed = item.revisionDate;
  return (
    <Card className="min-h-0 min-w-0 flex-1 p-0">
      <div className="flex flex-none flex-wrap items-center gap-x-4 gap-y-2.5 px-6 pt-5 pb-4">
        <ItemTile type={item.type} size={52} />
        <div className="flex min-w-35 flex-[1_1_140px] flex-col gap-1">
          <Truncate text={item.name} className="text-[20px] font-semibold tracking-[-0.015em]" />
          <Breadcrumb label="Where this item is" items={where} className="-ml-1.5 text-[14px]" />
        </div>
        <div className="ml-auto flex flex-none items-center gap-2">
          <IconButton icon="star" label={item.favorite ? "Remove from favorites" : "Add to favorites"} disabled={busy || undefined} onClick={onToggleFavorite} className={item.favorite ? "text-clay" : ""} />
          <Button tone="sage" disabled={busy} onClick={onEdit} className="font-semibold text-sage-text">
            Edit
          </Button>
          <AskTwiceButton icon="trash" label="Delete item" ask="Press again" disabled={busy || undefined} onConfirm={onDelete} />
        </div>
      </div>
      <div className="scroll flex min-h-0 flex-1 flex-col gap-3 px-6 pb-6">
        {fieldsOf(item).map((field) => {
          if (field.kind === "totp") {
            return <TotpRow key="totp" itemId={item.id} />;
          }
          if (field.kind === "plain") {
            return (
              <FieldRow
                key={field.key}
                label={field.label}
                value={field.value}
                mono={field.mono}
                extra={field.note ? <span className="text-[13px] whitespace-nowrap text-ink-muted">{field.note}</span> : undefined}
                onOpen={field.open ? () => openExternal(websiteUrl(field.value)).catch((err: unknown) => reportFailure("Couldn't open the website", err)) : undefined}
                onCopy={field.copy === false ? undefined : () => copyPlainField(field)}
                copied={copiedKey === field.key}
              />
            );
          }
          const shown = revealed[field.key];
          const copied = copiedKey === field.key;
          return (
            <FieldRow
              key={field.key}
              label={field.label}
              value={copied ? COPIED_NOTE : (shown ?? field.mask)}
              mono={copied ? false : field.mono && shown === undefined}
              multiline={shown !== undefined && field.multiline}
              reveal={{ shown: shown !== undefined, pending: pendingKey === field.key, onToggle: () => toggleReveal(field) }}
              onCopy={field.copy === false ? undefined : () => copySecretField(field)}
              copied={copied}
            />
          );
        })}
        <span className="px-1 pt-1.5 text-[13px] text-ink-muted" title={item.lastUsed ? `Last used ${usedExact(item.lastUsed)}` : undefined}>
          {usedLine(item.lastUsed, now)}
          {isStale(item, now) && item.lastUsed !== null ? " · idle a while" : ""}
        </span>
        {changed ? <span className="px-1 pt-1.5 text-[13px] text-ink-muted">{`Changed ${formatDay(changed)}, ${formatClock(changed)}`}</span> : null}
      </div>
    </Card>
  );
}

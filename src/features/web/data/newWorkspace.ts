import type { NasWebWorkspace } from "../../../types/nas";

const PENDING = "pending-";

/** A temporary workspace id: the box mints the real one, and until it answers the card is shown under this one. */
export function mintPendingWorkspaceId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `${PENDING}${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** Whether `id` is a temporary id, so the workspace is not on the box yet and can have no tabs, rename or delete. */
export function isPendingWorkspace(id: string): boolean {
  return id.startsWith(PENDING);
}

/** The workspace the device shows before the box has answered: a plain user workspace, last in the list. `id` is the temporary id its card already has, when the card was on screen before the name was settled. */
export function pendingWorkspace(name: string, order: number, id: string = mintPendingWorkspaceId()): NasWebWorkspace {
  return { id, name, order, created_at: new Date().toISOString() };
}

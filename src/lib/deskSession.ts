import type { DeskSession } from "../types";

const key = "locum-sync-desk-session";

export function getDeskSession(): DeskSession | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DeskSession;
    if (!parsed?.token || !parsed?.device?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setDeskSession(session: DeskSession): void {
  sessionStorage.setItem(key, JSON.stringify(session));
}

export function clearDeskSession(): void {
  sessionStorage.removeItem(key);
}

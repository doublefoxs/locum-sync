import type { DeskSession } from "../types";

const key = "locum-sync-desk-session";

/**
 * Front-desk tablets are shared kiosks. Keep the device session in
 * localStorage so closing the tab or restarting the browser does not force
 * staff to find the device secret again. "Sign out" still clears it.
 */
export function getDeskSession(): DeskSession | null {
  try {
    const raw = localStorage.getItem(key) ?? sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DeskSession;
    if (!parsed?.token || !parsed?.device?.id) return null;
    // Migrate sessions saved by older builds in sessionStorage.
    if (!localStorage.getItem(key)) localStorage.setItem(key, raw);
    sessionStorage.removeItem(key);
    return parsed;
  } catch {
    return null;
  }
}

export function setDeskSession(session: DeskSession): void {
  localStorage.setItem(key, JSON.stringify(session));
  sessionStorage.removeItem(key);
}

export function clearDeskSession(): void {
  localStorage.removeItem(key);
  sessionStorage.removeItem(key);
}

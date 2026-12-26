/**
 * Shared copy for browser-level network failures. These happen when no HTTP
 * response comes back at all: offline, blocked network, or a VPN/proxy that
 * only works on another network (for example a work laptop taken home).
 */
export const NETWORK_ERROR_MESSAGE =
  "Can't reach the Locum Sync server. Check this device's internet connection and try again. On a work laptop, turn off any VPN or proxy that only works in the office.";

const NETWORK_PATTERNS = [
  /failed to fetch/i,
  /fetch failed/i,
  /networkerror/i,
  /network request failed/i,
  /load failed/i,
  /internet connection appears to be offline/i,
  /the network connection was lost/i,
];

export function isNetworkFailureMessage(message: string): boolean {
  return NETWORK_PATTERNS.some((pattern) => pattern.test(message));
}

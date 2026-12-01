import { describe, expect, it } from "vitest";
import { RELEASE_NOTICE_HOURS, releaseWindow } from "../src/lib/release.js";

const HOUR_MS = 60 * 60 * 1000;

describe("release window", () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const start = (hours: number) => new Date(now + hours * HOUR_MS).toISOString();

  it("allows a release with plenty of notice", () => {
    const window = releaseWindow(start(72), now);
    expect(window.allowed).toBe(true);
    expect(window.reason).toBeNull();
    expect(window.msUntilCloses).toBe(24 * HOUR_MS);
  });

  it("allows a release just over 48 hours away", () => {
    expect(releaseWindow(start(48 + 1 / 60), now).allowed).toBe(true);
  });

  it("blocks a release at exactly 48 hours", () => {
    const window = releaseWindow(start(RELEASE_NOTICE_HOURS), now);
    expect(window.allowed).toBe(false);
    expect(window.reason).toContain("roster admin");
  });

  it("blocks a release inside the window", () => {
    const window = releaseWindow(start(6), now);
    expect(window.allowed).toBe(false);
    expect(window.msUntilCloses).toBe(-42 * HOUR_MS);
    expect(window.reason).toBe(
      "You can release this shift yourself until 48 hours before it starts. After that, please speak with a roster admin.",
    );
  });

  it("blocks a release for a shift that has already started", () => {
    expect(releaseWindow(start(-1), now).allowed).toBe(false);
  });

  it("defaults to now when no clock is passed", () => {
    expect(releaseWindow(new Date(Date.now() + 100 * HOUR_MS)).allowed).toBe(true);
    expect(releaseWindow(new Date(Date.now() - 1 * HOUR_MS)).allowed).toBe(false);
  });
});

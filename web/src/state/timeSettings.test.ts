import { describe, expect, it } from "vitest";
import { memoryStorage } from "../test-support/memoryStorage";
import {
  DEFAULT_TIME_MODE,
  STORAGE_KEY,
  loadTimeMode,
  sanitizeTimeMode,
  saveTimeMode,
  zoneOf,
} from "./timeSettings";

describe("which clock times are shown on", () => {
  it("opens on local time", () => {
    expect(DEFAULT_TIME_MODE).toBe("local");
    expect(loadTimeMode(memoryStorage())).toBe("local");
    expect(loadTimeMode(null)).toBe("local");
  });

  it("gives back what was saved", () => {
    const storage = memoryStorage();
    saveTimeMode("utc", storage);
    expect(loadTimeMode(storage)).toBe("utc");
  });

  it("falls back to the default when storage throws or holds something else", () => {
    expect(loadTimeMode(memoryStorage({}, true))).toBe("local");
    expect(loadTimeMode(memoryStorage({ [STORAGE_KEY]: '"gmt"' }))).toBe("local");
    expect(sanitizeTimeMode(3)).toBe("local");
  });

  it("does not throw when saving to storage that refuses it", () => {
    expect(() => saveTimeMode("utc", memoryStorage({}, true))).not.toThrow();
  });

  it("reads UTC in UTC and local in the browser's zone", () => {
    expect(zoneOf("utc", "Africa/Nairobi")).toBe("UTC");
    expect(zoneOf("local", "Africa/Nairobi")).toBe("Africa/Nairobi");
  });
});

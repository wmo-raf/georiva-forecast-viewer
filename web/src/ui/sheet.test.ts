import { afterEach, describe, expect, it } from "vitest";
import { useSheet } from "./sheet";

const sheet = useSheet();
afterEach(() => sheet.close());

describe("useSheet", () => {
  it("holds one sheet at a time", () => {
    sheet.toggle("layer");
    sheet.toggle("settings");
    expect(sheet.open.value).toBe("settings");
  });

  it("closes a sheet from the button that opened it", () => {
    sheet.toggle("model");
    sheet.toggle("model");
    expect(sheet.open.value).toBeNull();
  });

  it("says whether there was one to close, so the map knows whose the tap was", () => {
    expect(sheet.close()).toBe(false);
    sheet.toggle("model");
    expect(sheet.close()).toBe(true);
    expect(useSheet().open.value).toBeNull();
  });
});

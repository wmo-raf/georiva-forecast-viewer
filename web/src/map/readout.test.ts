import { describe, expect, it } from "vitest";
import { hovers, readout } from "./readout";

describe("the hover readout", () => {
  it("says the value and its unit, rounded to the quantity's decimals", () => {
    expect(readout({ value: 24.36 }, 0, "°C")).toEqual({ value: "24", unit: "°C" });
    expect(readout({ value: 1013.26 }, 1, "hPa")).toEqual({ value: "1013.3", unit: "hPa" });
  });

  it("reads a value the style draws transparent", () => {
    expect(readout({ value: 0 }, 1, "mm")).toEqual({ value: "0.0", unit: "mm" });
  });

  it("says a value below the variable's range is below it, at the limit's own precision", () => {
    expect(readout({ below: 0.5 }, 0, "mm")).toEqual({ value: "< 0.5", unit: "mm" });
  });

  it("says a value above the variable's range is above it", () => {
    expect(readout({ above: 250 }, 1, "mm")).toEqual({ value: "> 250", unit: "mm" });
  });

  it("never says a negative nothing", () => {
    expect(readout({ value: -0.2 }, 0, "°C")).toEqual({ value: "0", unit: "°C" });
  });

  it("says the number alone for a quantity with no unit", () => {
    expect(readout({ value: 0.42 }, 2, "")).toEqual({ value: "0.42", unit: "" });
  });

  it("says nothing where the pixel holds no value", () => {
    expect(readout(null, 0, "°C")).toBeNull();
    expect(readout({ value: Number.NaN }, 0, "°C")).toBeNull();
  });
});

describe("who gets a readout", () => {
  it("is a mouse or trackpad, not a finger or a pen", () => {
    expect(hovers({ pointerType: "mouse" })).toBe(true);
    expect(hovers({ pointerType: "touch" })).toBe(false);
    expect(hovers({ pointerType: "pen" })).toBe(false);
  });
});

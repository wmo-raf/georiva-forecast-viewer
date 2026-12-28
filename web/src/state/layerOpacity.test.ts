import { describe, expect, it } from "vitest";
import { memoryStorage } from "../test-support/memoryStorage";
import { DEFAULT_LAYER_OPACITY, MIN_LAYER_OPACITY, loadLayerOpacity, sanitizeLayerOpacity, saveLayerOpacity } from "./layerOpacity";

describe("the layer's opacity", () => {
  it("is what was remembered", () => {
    const storage = memoryStorage();
    expect(loadLayerOpacity(storage)).toBe(DEFAULT_LAYER_OPACITY);
    saveLayerOpacity(0.4, storage);
    expect(loadLayerOpacity(storage)).toBe(0.4);
  });

  it("never leaves the map without its layer", () => {
    expect(sanitizeLayerOpacity(0)).toBe(MIN_LAYER_OPACITY);
    expect(sanitizeLayerOpacity(7)).toBe(1);
    expect(sanitizeLayerOpacity("0.5")).toBe(DEFAULT_LAYER_OPACITY);
    expect(sanitizeLayerOpacity(NaN)).toBe(DEFAULT_LAYER_OPACITY);
  });
});

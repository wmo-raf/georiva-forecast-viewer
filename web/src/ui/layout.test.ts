import { describe, expect, it } from "vitest";
import { layoutFor, useLayout } from "./layout";

describe("layoutFor", () => {
  it("is the desktop's on a page neither narrow nor a phone held sideways", () => {
    expect(layoutFor(false, false)).toBe("desktop");
  });

  it("is upright on a narrow page", () => {
    expect(layoutFor(true, false)).toBe("upright");
  });

  it("is sideways on a phone held sideways, a small one that is narrow too included", () => {
    expect(layoutFor(false, true)).toBe("sideways");
    expect(layoutFor(true, true)).toBe("sideways");
  });
});

describe("useLayout", () => {
  it("is the desktop's where there is no window to ask", () => {
    const { layout, phone } = useLayout();
    expect(layout.value).toBe("desktop");
    expect(phone.value).toBe(false);
  });
});

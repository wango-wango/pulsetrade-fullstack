import { describe, expect, it } from "vitest";
import { sourceBadge } from "../format";

describe("sourceBadge", () => {
  it("returns 富邦即時 badge for FUBON_NEO", () => {
    const badge = sourceBadge("FUBON_NEO");
    expect(badge).not.toBeNull();
    expect(badge?.label).toBe("富邦即時");
    expect(badge?.cls).toContain("emerald");
  });

  it("returns 即時 badge for LIVE", () => {
    const badge = sourceBadge("LIVE");
    expect(badge).toEqual({ label: "即時", cls: "bg-up/20 text-up" });
  });
});

import { describe, expect, it } from "vitest";
import { loadEvalSet } from "./alerts";
import { cleanAttackText, splitText } from "./ingest";
import { toOrTsQuery } from "./search";

describe("splitText", () => {
  it("keeps short text in one piece", () => {
    expect(splitText("one\n\ntwo", 100)).toEqual(["one\n\ntwo"]);
  });
  it("splits on paragraphs and stays under the limit", () => {
    const text = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} ${"x".repeat(40)}`).join("\n\n");
    const pieces = splitText(text, 120);
    expect(pieces.length).toBeGreaterThan(1);
    for (const p of pieces) expect(p.length).toBeLessThanOrEqual(120);
  });
});

describe("cleanAttackText", () => {
  it("removes citations and links", () => {
    expect(cleanAttackText("Uses [PowerShell](https://x) (Citation: Foo 2020).")).toBe("Uses PowerShell .");
  });
});

describe("toOrTsQuery", () => {
  it("builds an OR query without duplicates or punctuation", () => {
    expect(toOrTsQuery("Certutil, certutil -urlcache!")).toBe("certutil | urlcache");
  });
  it("returns an empty string for empty input", () => {
    expect(toOrTsQuery("!!")).toBe("");
  });
});

describe("evaluation set", () => {
  it("is valid and has unique ids", async () => {
    const items = await loadEvalSet();
    expect(items.length).toBeGreaterThanOrEqual(40);
    expect(new Set(items.map((i) => i.alert.id)).size).toBe(items.length);
    for (const { label } of items) {
      if (label.verdict === "false_positive") {
        expect(label.technique).toBeNull();
        expect(label.should_open_case).toBe(false);
      }
    }
  });
});

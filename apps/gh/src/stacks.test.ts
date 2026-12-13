import { describe, expect, it } from "vitest";
import { buildPrStacks } from "./stacks";

const pr = (number: number, headRef: string, baseRef: string, updatedAt = `2026-01-0${number}T00:00:00Z`) => ({
  id: `quak/db#${number}`, repo: "quak/db", number, headRef, baseRef, updatedAt,
});

describe("buildPrStacks", () => {
  it("builds parent/child stacks and sorts children by PR number", () => {
    const groups = buildPrStacks([pr(3, "top", "middle"), pr(2, "middle", "bottom"), pr(1, "bottom", "main")]);
    expect(groups).toHaveLength(1);
    expect(groups[0].members.map((pr) => pr.number)).toEqual([1, 2, 3]);
  });

  it("keeps independent PRs, duplicate heads, and stable identities safe", () => {
    expect(buildPrStacks([pr(3, "feature", "main")])).toHaveLength(1);
    const sameHead = buildPrStacks([pr(3, "feature", "main"), pr(4, "feature", "main")]);
    expect(sameHead.flatMap((group) => group.members).map((pr) => pr.number).sort()).toEqual([3, 4]);
    const duplicate = pr(3, "feature", "main");
    expect(buildPrStacks([duplicate, duplicate]).flatMap((group) => group.members)).toHaveLength(1);
  });
});

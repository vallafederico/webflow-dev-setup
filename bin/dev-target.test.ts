import { describe, expect, test } from "bun:test";
import { checkoutLabel, parseWorktrees, resolveCheckout } from "./dev-target";

const PORCELAIN = `worktree /repo
HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
branch refs/heads/feat/cloudflare-hosting

worktree /wt/t3-1fdd4399
HEAD bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
branch refs/heads/feat/hero

worktree /wt/t3-445dd320
HEAD cccccccccccccccccccccccccccccccccccccccc
detached

worktree /wt/gone
HEAD dddddddddddddddddddddddddddddddddddddddd
branch refs/heads/feat/gone
prunable gitdir file points to non-existent location
`;

const checkouts = parseWorktrees(PORCELAIN);

describe("parseWorktrees", () => {
  test("reads branches and detached heads, skips prunable", () => {
    expect(checkouts.map((c) => [c.path, c.branch])).toEqual([
      ["/repo", "feat/cloudflare-hosting"],
      ["/wt/t3-1fdd4399", "feat/hero"],
      ["/wt/t3-445dd320", null],
    ]);
    expect(checkoutLabel(checkouts[2])).toBe("t3-445dd320 @ ccccccc");
  });
});

describe("resolveCheckout", () => {
  const pick = (q: string) => {
    const r = resolveCheckout(q, checkouts);
    return "checkout" in r ? r.checkout.path : r.error;
  };

  test("by branch, folder, path, or a unique part of one", () => {
    expect(pick("feat/hero")).toBe("/wt/t3-1fdd4399");
    expect(pick("t3-445dd320")).toBe("/wt/t3-445dd320");
    expect(pick("/wt/t3-1fdd4399")).toBe("/wt/t3-1fdd4399");
    expect(pick("hero")).toBe("/wt/t3-1fdd4399");
  });

  test("main is the main checkout when no branch is called main", () => {
    expect(pick("main")).toBe("/repo");
  });

  test("an ambiguous or unknown name lists the worktrees", () => {
    expect(pick("t3-")).toContain("more than one");
    expect(pick("nope")).toContain("git worktree add");
  });
});

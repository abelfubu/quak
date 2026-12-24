import { test as base, expect, type Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function fixturePr(number = 1) {
  const repo = number === 1 ? "quak/suite" : "quak/db";
  return {
    id: `${repo}#${number}`, number, repo,
    title: number === 1 ? "Add the shared command palette" : "Persist suite configuration",
    author: number === 1 ? "ada" : "octocat", headRef: number === 1 ? "feat/shared-palette" : "fix/suite-config", baseRef: "main", state: "OPEN", isDraft: number === 2,
    mergeable: "MERGEABLE", mergeStateStatus: "CLEAN",
    reviewDecision: number === 1 ? "" : "CHANGES_REQUESTED",
    unresolvedThreads: number === 1 ? 1 : 2,
unresolvedThreadAuthors: number === 1 ? ["zoe"] : ["ada"],
reviewRequestedAt: "2026-08-10T12:00:00Z",
    additions: 240, deletions: 48, changedFiles: 4, commentsCount: 3,
    comments: ["Needs review from Zoe"], labels: [number === 1 ? "enhancement" : "bug"],
    inlineComments: number === 1 ? [{ id: "comment-1", databaseId: 100, threadId: "thread-1", path: "src/App.tsx", line: 42, body: "Use the shared component", author: "ada" }] : [],
    checks: number === 1 ? "SUCCESS" : "FAILURE",
    checkCounts: { passed: number === 1 ? 3 : 1, failed: number === 1 ? 0 : 2, running: 0, cancelled: 0, total: 3 },
    approvedBy: number === 1 ? ["zoe"] : [], changesBy: number === 2 ? ["ada"] : [], requestedReviewers: number === 1 ? ["octocat"] : ["@quak/reviewers"],
    url: `https://github.com/${repo}/pull/${number}`,
    createdAt: "2026-05-01T12:00:00Z", updatedAt: "2026-05-04T12:00:00Z",
    body: number === 1 ? "Move the command palette into @quak/ui.\n\nAll suite apps can now supply typed actions and scopes.\n\nCloses #42." : "Migrate configuration to review.yml.",
    sectionIds: [] as string[],
  };
}

export async function installGhMock(page: Page) {
  const first = fixturePr(1);
  const second = fixturePr(2);
  await page.addInitScript(({ first, second }) => {
    const calls: Array<{ cmd: string; args: unknown }> = [];
    const readyIds = new Set<string>();
    let appearanceSettings = { theme: "system", colorTheme: "github", primaryColor: null, primaryColorLight: "#000000", primaryColorDark: "#ffffff" };
    (window as any).__GH_CALLS__ = calls;
    const realPrFields = (pr: any) => {
      const real = (window as any).__GH_REAL_11481__;
      if (!real || pr.id !== first.id) return {};
      const checks = real.statusCheckRollup.filter((check: any) => check.conclusion !== "SKIPPED");
      const failed = checks.filter((check: any) => ["FAILURE", "TIMED_OUT", "ACTION_REQUIRED"].includes(check.conclusion)).length;
      const running = checks.filter((check: any) => check.status !== "COMPLETED").length;
      const cancelled = checks.filter((check: any) => ["CANCELLED", "STARTUP_FAILURE"].includes(check.conclusion)).length;
      return {
        id: "nomoapp/nomo-server-app#11481", repo: "nomoapp/nomo-server-app", number: real.number,
        title: real.title, isDraft: real.isDraft,
        checks: failed ? "FAILURE" : running ? "PENDING" : "SUCCESS",
        checkCounts: { passed: checks.length - failed - running - cancelled, failed, running, cancelled, total: checks.length },
        url: "https://github.com/nomoapp/nomo-server-app/pull/11481",
      };
    };
    (window as any).__TAURI_INTERNALS__ = {
      transformCallback: (fn: unknown) => { void fn; return 0; },
      invoke: async (cmd: string, args: any) => {
        calls.push({ cmd, args });
        if (cmd === "load_appearance_settings") return { ...appearanceSettings, ...(window as any).__GH_REMOTE_APPEARANCE__ };
        if (cmd === "save_appearance_settings") {
          appearanceSettings = args.settings;
          return appearanceSettings;
        }
        if (cmd === "load_review_config") return {
          path: "/tmp/quak/review.yml",
          sections: [
            { id: "mine", label: "Mine", queries: ["author:@me"], view: "grouped" },
            { id: "review", label: "Review", queries: ["review-requested:@me"], view: "grouped" },
            { id: "stacked", label: "Stacked", queries: ["repo:quak/suite"], view: (window as any).__GH_STACKED_VIEW__ ? "stacked" : "flat" },
          ],
        };
        if (cmd === "github_user") return "octocat";
        if (cmd === "github_accounts") return (window as any).__GH_ACCOUNTS__ ?? [{ username: "octocat", hostname: "github.com", active: true }];
        if (cmd === "github_switch_account") {
          const accounts = (window as any).__GH_ACCOUNTS__ ?? [];
          const selected = accounts.find((account: any) => account.username === args.username && account.hostname === args.hostname);
          if (!selected) throw new Error("GitHub account is not available");
          (window as any).__GH_ACCOUNTS__ = accounts.map((account: any) => ({ ...account, active: account === selected }));
          return null;
        }
        if (cmd === "merge_pr") {
          if ((window as any).__GH_FAIL_MERGE__) throw new Error("Repository policy rejected the merge");
          return "squash";
        }
        if (cmd === "search_prs") {
          if ((window as any).__GH_FAIL_SYNC__) throw new Error("GitHub search failed");
          const queries = args.queries as Array<[string, string, string]>;
          const delay = (window as any).__GH_SEARCH_DELAY__ as number | undefined;
          if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
          const failedIds = new Set((window as any).__GH_FAIL_REVIEW_QUEUE__ ? ["review"] : []);
          const activeQueries = queries.filter(([id]) => !failedIds.has(id));
          return {
            prs: [first, second].map((pr) => ({ ...pr,
              body: (window as any).__GH_MERMAID_XSS__ && pr.id === first.id ? ["```mermaid", 'graph TD; X["<img src=x onerror=window.__markdownXss=true>"];', "```"].join("\n") : (window as any).__GH_MARKDOWN__ && pr.id === first.id ? [
                "# Release notes", "", "**Safe** [Documentation](https://example.com)", "", "- First item", "- [x] Completed", "- [ ] Remaining", "", "| Status | Category | Total |", "| --- | --- | --- |", "| 🔴 | Lines | `21824 / 47083` |", "| 🟢 | Statements | **47.0%** |", "",
                "```diff", " <ClientDataEdit> / <SupplierDataEdit>", "-    <vat id>", "+    <MerchantTaxIdentifiers> # picked by business country", "", "```", "",
"```ts", "const answer: number = 42;", "```", "",
                "```mermaid", "flowchart TD", "  A[Existing Advisor / Public API / batch callers] --> B[Existing accountant authentication]", "  C[Existing backoffice importer] --> D[Existing backoffice authorization]", "  B --> E[CHANGED in this PR: shared Zod batch request validation]", "  D --> E", "  E --> F{Direct billing selected?}", "  F -->|Yes| G[NEW in this PR: reject unsupported choice before writes]", "  F -->|No| H[Existing creation use case and database transaction]", "  H --> I[CHANGED in this PR: validate existing batch success response]", "  I --> J[Existing success status and business IDs]", "```", "",
                '<script>window.__markdownXss = true</script><img src="x" onerror="window.__markdownXss = true">',
              ].join("\n") : pr.body,
              checks: (window as any).__GH_CI_FAILED__ && pr.id === first.id ? "FAILURE" : (window as any).__GH_CI_RUNNING__ && pr.id === first.id ? "PENDING" : pr.checks,
              checkCounts: (window as any).__GH_CI_FAILED__ && pr.id === first.id ? { passed: 37, failed: 1, running: 0, cancelled: 0, total: 38 } : (window as any).__GH_CI_RUNNING__ && pr.id === first.id ? { passed: 1, failed: 0, running: 2, cancelled: 0, total: 3 } : pr.checkCounts,
              ...((window as any).__GH_CI_FAILED__ && pr.id === first.id ? { checksRollup: [
                { name: "Core Unit Tests", status: "completed", conclusion: "success" },
                { name: "Failed check", status: "completed", conclusion: "failure" },
                { name: "Stale running check", status: "in_progress", conclusion: null },
              ] } : {}),
              unresolvedThreads: (window as any).__GH_ALLOW_MERGE__ && pr.id === first.id ? 0 : pr.unresolvedThreads,
              repo: (window as any).__GH_STACKED_VIEW__ && pr.id === second.id ? first.repo : pr.repo, id: (window as any).__GH_STACKED_VIEW__ && pr.id === second.id ? `${first.repo}#${pr.number}` : pr.id, baseRef: (window as any).__GH_STACKED_VIEW__ && pr.id === second.id ? first.headRef : pr.baseRef, isDraft: (window as any).__GH_FORCE_DRAFT__ || (readyIds.has(pr.id) ? false : pr.isDraft), ...realPrFields(pr), sectionIds: activeQueries.map(([id]) => id) })),
            sections: queries.map(([id, label]) => ({ id, label, count: failedIds.has(id) ? 0 : 2, failed: failedIds.has(id), error: failedIds.has(id) ? "Review queue unavailable" : null })),
          };
        }
        if (cmd === "approve_pr") {
          if ((window as any).__GH_FAIL_APPROVAL__) throw new Error("GitHub rejected the approval");
          return null;
        }
        if (cmd === "submit_review") {
          if ((window as any).__GH_FAIL_REVIEW__) throw new Error("GitHub review failed");
          return null;
        }
        if (cmd === "list_labels") {
          if ((window as any).__GH_FAIL_LABEL_LIST__) throw new Error("Could not list repository labels");
          return ["bug", "needs review", "Café", "priority"];
        }
        if (cmd === "add_labels") {
          if ((window as any).__GH_FAIL_LABELS__) throw new Error("GitHub rejected the labels");
          return null;
        }
        if (cmd === "mark_pr_ready") {
          if ((window as any).__GH_FAIL_READY__) throw new Error("GitHub rejected ready for review");
          readyIds.add(args.pr.id);
          return null;
        }
        if (cmd === "open_quak_review") {
          if ((window as any).__GH_FAIL_REVIEW_APP__) throw new Error("quak review is not installed or could not be opened");
          return null;
        }
        if (cmd === "open_pr") {
          if ((window as any).__GH_FAIL_OPEN__) throw new Error("Could not open browser");
          return null;
        }
        if (cmd === "list_reviewers") {
          if ((window as any).__GH_FAIL_REVIEWER_LIST__) throw new Error("Could not list collaborators");
          return ["zoe", "ada", "octocat"];
        }
        if (cmd === "request_reviewers") {
          if ((window as any).__GH_FAIL_REVIEWERS__) throw new Error("GitHub rejected reviewers");
          return null;
        }
        if (cmd === "assign_self") {
          if ((window as any).__GH_FAIL_ASSIGN__) throw new Error("GitHub rejected assignment");
          return null;
        }
        return null;
      },
    };
  }, { first, second });
}

export async function invokeCalls(page: Page, command?: string) {
  const calls = await page.evaluate(() => (window as any).__GH_CALLS__ as Array<{ cmd: string; args: unknown }>);
  return command ? calls.filter((call) => call.cmd === command) : calls;
}

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installGhMock(page);
    await use(page);
  },
});
export { expect, ROOT };

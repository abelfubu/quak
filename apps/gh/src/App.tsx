import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { getGhTransport } from "./transport";
import { Button, CommandPalette, ConfirmModal, ContextTabs, Icon, IconButton, Input, Kbd, MarkdownRenderer, Modal, MultiSelectDialog, ProductLabel, QuakLogo, startWindowDrag, ToastHost, UpdateNotice, betaChannelVersion, type CommandPaletteItem } from "@quak/ui";
import type { PullRequest, ReviewConfig, ReviewSection, SearchResult } from "./types";
import { ApprovalDialog, DEFAULT_APPROVAL_MESSAGE } from "./ApprovalDialog";
import { ReviewDialog } from "./ReviewDialog";
import type { ReviewEvent } from "./reviewWorkflow";
import { getMergeEligibility, getMarkReadyEligibility } from "./reviewWorkflow";
import { toast } from "./toast";
import { filterPullRequests } from "./filter";
import { parseGhDeepLink, parseGhBrowserSelection, type GhDeepLink } from "./deepLinks";
import { buildPrStacks } from "./stacks";
import { resolvePrStatus } from "./status";
import { SettingsModal } from "./SettingsModal";
import { createGhAppearance } from "./appearance";
import "./styles.css";

const DEFAULT_SECTION: ReviewSection = { id: "mine", label: "My PRs", queries: ["author:@me"], query: null, view: "grouped", icon: "✎" };
const UI_STORAGE_KEY = "quak.gh.ui.v1";
const DEFAULT_SEQUENCES: Record<string, string[]> = { first: ["g g"], "next-tab": ["g t"], "previous-tab": ["g T"] };

type StoredUi = { sectionId?: string; foldedGroups?: Record<string, boolean> };
type GithubAccount = { username: string; hostname: string; active: boolean };

function readStoredUi(): StoredUi {
  try { return JSON.parse(localStorage.getItem(UI_STORAGE_KEY) ?? "{}") as StoredUi; }
  catch { return {}; }
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function relativeTime(value: string) {
  const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return `${Math.floor(seconds / 604800)}w`;
}

function checksRunning(pr: PullRequest) {
  if (pr.checkCounts.failed > 0 || pr.checks === "FAILURE" || pr.checks === "ERROR") return false;
  return pr.checkCounts.running > 0 || ["PENDING", "IN_PROGRESS", "QUEUED", "WAITING", "REQUESTED"].includes(pr.checks);
}

function checkIcon(pr: PullRequest) {
  if (checksRunning(pr)) return "refresh" as const;
  if (pr.checks === "FAILURE" || pr.checks === "ERROR") return "warning" as const;
  if (pr.checks === "SUCCESS") return "check" as const;
  return "clock" as const;
}

export default function App() {
  const appearance = createGhAppearance();
  const invoke = getGhTransport().invoke;
  const storedUi = readStoredUi();
  const [config, setConfig] = createSignal<ReviewConfig | null>(null);
  const [user, setUser] = createSignal("");
  const [accounts, setAccounts] = createSignal<GithubAccount[]>([]);
  const [accountSwitching, setAccountSwitching] = createSignal(false);
  const [prs, setPrs] = createSignal<PullRequest[]>([]);
  const [sectionResults, setSectionResults] = createSignal<SearchResult["sections"]>([]);
  const [sectionId, setSectionId] = createSignal(storedUi.sectionId ?? "mine");
  const [foldedGroups, setFoldedGroups] = createSignal<Record<string, boolean>>(storedUi.foldedGroups ?? { "review:review:teams": true });
  const [selectedId, setSelectedId] = createSignal("");
  const [filter, setFilter] = createSignal("");
  const [queryOpen, setQueryOpen] = createSignal(false);
  const [queryDraft, setQueryDraft] = createSignal("");
  const [preview, setPreview] = createSignal(true);
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [paletteScope, setPaletteScope] = createSignal("all");
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
 const [appVersion, setAppVersion] = createSignal("0.1.0-beta.0");
  const [approvalPr, setApprovalPr] = createSignal<PullRequest | null>(null);
  const [approving, setApproving] = createSignal(false);
  const [approvalError, setApprovalError] = createSignal("");
  const [approvalMessage, setApprovalMessage] = createSignal(DEFAULT_APPROVAL_MESSAGE);
  const [labelPr, setLabelPr] = createSignal<PullRequest | null>(null);
  const [labelOptions, setLabelOptions] = createSignal<string[]>([]);
  const [selectedLabels, setSelectedLabels] = createSignal<string[]>([]);
  const [labelsLoading, setLabelsLoading] = createSignal(false);
  const [labelsBusy, setLabelsBusy] = createSignal(false);
  const [labelError, setLabelError] = createSignal("");
  const [reviewerPr, setReviewerPr] = createSignal<PullRequest | null>(null);
  const [reviewerOptions, setReviewerOptions] = createSignal<string[]>([]);
  const [selectedReviewers, setSelectedReviewers] = createSignal<string[]>([]);
  const [reviewersLoading, setReviewersLoading] = createSignal(false);
  const [reviewersBusy, setReviewersBusy] = createSignal(false);
  const [reviewerError, setReviewerError] = createSignal("");
  const [readyPr, setReadyPr] = createSignal<PullRequest | null>(null);
  const [readyBusy, setReadyBusy] = createSignal(false);
  const [readyError, setReadyError] = createSignal("");
  const [mergePr, setMergePr] = createSignal<PullRequest | null>(null);
  const [mergeBusy, setMergeBusy] = createSignal(false);
  const [mergeError, setMergeError] = createSignal("");
 const mergeEligibility = createMemo(() => mergePr() ? getMergeEligibility(mergePr()!) : null);
 const [reviewTarget, setReviewTarget] = createSignal<PullRequest | null>(null);
 const [reviewBusy, setReviewBusy] = createSignal(false);
 const [reviewError, setReviewError] = createSignal("");
 const [reviewAppPr, setReviewAppPr] = createSignal<PullRequest | null>(null);
 const [reviewAppOpening, setReviewAppOpening] = createSignal(false);
 const [reviewAppError, setReviewAppError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal("");
  const [staleError, setStaleError] = createSignal("");
  const [lastRefresh, setLastRefresh] = createSignal(Date.now());
  const [clockTick, setClockTick] = createSignal(0);
  const [mode, setMode] = createSignal("NORMAL");
  let filterInput: HTMLInputElement | undefined;
  let list: HTMLDivElement | undefined;
  let previewBody: HTMLDivElement | undefined;
  let labelRequest = 0;
  let reviewerRequest = 0;
  let refreshInFlight = false;
  let pendingDeepLink: GhDeepLink | null = null;
  let unlistenDeepLink: (() => void) | undefined;
 const deepLinkEvent = (event: Event) => handleDeepLink((event as CustomEvent<string>).detail);
  let refreshPending = false;
  let refreshPendingForce = false;
  let stopped = false;
  let refreshTimer: number | undefined;
  let clockTimer: number | undefined;
  let pendingSequence = "";
  let sequenceTimer: number | undefined;

  const sections = createMemo(() => config()?.sections.length ? config()!.sections : [DEFAULT_SECTION]);
  const currentSection = createMemo(() => sections().find((section) => section.id === sectionId()) ?? sections()[0]);
  const statusFor = (pr: PullRequest) => {
 const status = resolvePrStatus(pr, currentSection().queries.some((query) => query.includes("review-requested:")));
 return pr.checkCounts.failed > 0 ? status : checksRunning(pr) ? { ...status, icon: "refresh" as const } : status;
 };
  const visiblePrs = createMemo(() => filterPullRequests(prs(), currentSection().id, filter()));
  const stackedGroups = createMemo(() => buildPrStacks(visiblePrs()));
  const groups = createMemo((): Array<[string, PullRequest[], string?]> => {
    if (currentSection().view === "flat") return [["All repositories", visiblePrs()]];
    if (currentSection().view === "stacked") return stackedGroups().map((group) => [`${group.repo} · ${group.members[0].headRef}`, group.members.slice().reverse(), `stack:${group.id}`]);
    if (currentSection().queries.some((query) => query.includes("review-requested:"))) {
      const direct = visiblePrs().filter((pr) => pr.requestedReviewers.includes(user())).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      const teams = visiblePrs().filter((pr) => !pr.requestedReviewers.includes(user())).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      return [
        ...(direct.length ? [["Requested from you", direct, "review:you"] as [string, PullRequest[], string?]] : []),
        ...(teams.length ? [["Your teams", teams, "review:teams"] as [string, PullRequest[], string?]] : []),
      ];
    }
    const result = new Map<string, PullRequest[]>();
    for (const pr of visiblePrs()) result.set(pr.repo, [...(result.get(pr.repo) ?? []), pr]);
    return [...result.entries()];
  });
  const navigablePrs = createMemo(() => groups()
    .filter(([repo, , foldId]) => !foldedGroups()[groupKey(repo, foldId)])
    .flatMap(([, items]) => items));
  const selected = createMemo(() => selectedId() === "__none__" ? undefined : navigablePrs().find((pr) => pr.id === selectedId()) ?? navigablePrs()[0]);
  const organization = createMemo(() => prs()[0]?.repo.split("/")[0] ?? "");
  const selectedIndex = createMemo(() => Math.max(0, navigablePrs().findIndex((pr) => pr.id === selected()?.id)));
  const totalOpen = createMemo(() => prs().filter((pr) => pr.state === "OPEN").length);
  const syncSummary = () => {
    clockTick();
    const drafts = prs().filter((pr) => pr.isDraft).length;
    const changes = prs().filter((pr) => pr.reviewDecision === "CHANGES_REQUESTED").length;
    return `${syncError() ? "Sync issue" : `Synced ${relativeTime(new Date(lastRefresh()).toISOString())}`} · ${totalOpen()} open · ${drafts} draft · ${changes} changes`;
  };
  const syncError = createMemo(() => staleError() || sectionResults().find((section) => section.failed)?.error || "");
  function foldKey(repo: string) { return `${currentSection().id}:${repo}`; }
  function groupKey(repo: string, foldId?: string) { return foldId ? `${currentSection().id}:${foldId}` : foldKey(repo); }
  function toggleGroup(repo: string, items: PullRequest[], foldId?: string) {
    if (currentSection().id !== "review" && currentSection().view !== "stacked") return;
 if (currentSection().view === "stacked" && items.length < 2) return;
    const key = groupKey(repo, foldId);
    const folding = !foldedGroups()[key];
    setFoldedGroups((current) => ({ ...current, [key]: folding }));
    if (folding && items.some((pr) => pr.id === selected()?.id)) setSelectedId(navigablePrs()[0]?.id ?? "");
  }

  function selectDeepLinkedPr(target: PullRequest) {
    setSectionId(target.sectionIds[0] ?? currentSection().id);
    setFilter("");
    setFoldedGroups({});
    setSelectedId(target.id);
    setPreview(true);
    setPaletteScope("action");
    setPaletteOpen(true);
    setNotice(`Selected ${target.repo}#${target.number}`);
  }

  function handleDeepLink(raw: string) {
    try {
      const link = parseGhDeepLink(raw);
      const target = prs().find((pr) => pr.repo === link.repo && pr.number === link.number);
      if (target) selectDeepLinkedPr(target);
      else { pendingDeepLink = link; void load(false); }
    } catch (cause) {
      toast.error(`Invalid quak gh deep link: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }

  async function load(showSuccess = true, background = false) {
    if (stopped) return;
    if (refreshInFlight) {
      refreshPending = true;
      refreshPendingForce ||= !background;
      return;
    }
    refreshInFlight = true;
    if (!background) {
      setLoading(true);
      setError("");
    }
    try {
      const review = await invoke<ReviewConfig>("load_review_config");
      const queries = review.sections.flatMap((section) => section.queries.map((query) => [section.id, section.label, query] as [string, string, string]));
      const result = await invoke<SearchResult>("search_prs", { queries, forceRefresh: true });
      setConfig(review);
      const nextSection = review.sections.find((section) => section.id === sectionId()) ?? review.sections[0] ?? DEFAULT_SECTION;
      setSectionId(nextSection.id);
      const failed = result.sections.some((section) => section.failed);
      const failedIds = new Set(result.sections.filter((section) => section.failed).map((section) => section.id));
      let nextPrs = result.prs;
      if (failedIds.size) {
        const merged = new Map(result.prs.filter((pr) => !pr.sectionIds.some((id) => failedIds.has(id))).map((pr) => [pr.id, pr]));
        for (const previous of prs().filter((pr) => pr.sectionIds.some((id) => failedIds.has(id)))) {
          const current = merged.get(previous.id);
          if (current) current.sectionIds = [...new Set([...current.sectionIds, ...previous.sectionIds])];
          else merged.set(previous.id, previous);
        }
        nextPrs = [...merged.values()];
      }
      setPrs(nextPrs);
      if (pendingDeepLink) {
        const target = nextPrs.find((pr) => pr.repo === pendingDeepLink!.repo && pr.number === pendingDeepLink!.number);
        if (target) selectDeepLinkedPr(target);
        else toast.show(`Pull request ${pendingDeepLink.repo}#${pendingDeepLink.number} is not in the configured queues`, "info");
        pendingDeepLink = null;
      }
      setSelectedId((current) => current === "__none__" || nextPrs.some((pr) => pr.id === current) ? current : nextPrs[0]?.id ?? "");
      setSectionResults(result.sections);
      setStaleError(failed
      ? result.sections.filter((section) => section.failed).map((section) => `${section.label}: ${section.error ?? "GitHub query failed"}`).join(" · ")
      : "");
      setLastRefresh(Date.now());
      if (showSuccess) {
        if (failed) toast.error("Some pull-request queues failed to sync");
        else toast.success("Pull requests synced");
      }
      void invoke<string>("github_user").then(setUser).catch(() => setUser(""));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (background) setStaleError(`Background sync failed: ${message}`);
      else {
        if (prs().length) setStaleError(`Sync failed: ${message}`);
        else setError(message);
        toast.error(`GitHub sync failed: ${message}`);
      }
    } finally {
      if (!background) setLoading(false);
      refreshInFlight = false;
      if (refreshPending && !stopped) {
        const forceFollowUp = refreshPendingForce;
        refreshPending = false;
        refreshPendingForce = false;
        queueMicrotask(() => { void load(false, !forceFollowUp); });
      }
    }
  }

  function selectSection(id: string) {
    setSectionId(id);
    setFilter("");
    const first = prs().find((pr) => pr.sectionIds.includes(id));
    setSelectedId(first?.id ?? "");
    list?.focus();
  }

  function cycleSection(delta: number) {
    const index = sections().findIndex((section) => section.id === currentSection().id);
    const next = sections()[(index + delta + sections().length) % sections().length];
    if (next) selectSection(next.id);
  }

  function move(delta: number) {
    const items = navigablePrs();
    if (!items.length) return;
    const index = items.findIndex((pr) => pr.id === selected()?.id);
    const next = (index + delta + items.length) % items.length;
    setSelectedId(items[next].id);
    queueMicrotask(() => document.querySelector(`[data-pr-id="${CSS.escape(items[next].id)}"]`)?.scrollIntoView({ block: "nearest" }));
  }

  function toggleFold() {
    const pr = selected();
    if (!pr) return;
    const group = groups().find(([, items]) => items.some((member) => member.id === pr.id));
    if (group) toggleGroup(...group);
  }

  async function openExternalLink(url: string) {
    try { await invoke("open_pr", { url }); }
    catch (cause) { toast.error(`Could not open link: ${cause instanceof Error ? cause.message : String(cause)}`); }
  }

  let openingPr = false;
  async function openSelected() {
    const pr = selected();
    if (!pr || openingPr) return;
    openingPr = true;
    try {
      await invoke("open_pr", { url: pr.url });
      toast.success(`Opened ${pr.repo}#${pr.number} in your browser`);
    } catch (cause) {
      toast.error(`Could not open pull request: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally { openingPr = false; }
  }

  async function openInReviewApp(pr = selected()) {
    if (!pr || reviewAppOpening()) return;
    setReviewAppOpening(true);
    setReviewAppError("");
    try {
      await invoke("open_quak_review", { repo: pr.repo, number: pr.number });
      toast.success(`Opened ${pr.repo}#${pr.number} in quak review`);
    } catch (cause) {
      setReviewAppError(cause instanceof Error ? cause.message : String(cause));
      setReviewAppPr(pr);
    } finally {
      setReviewAppOpening(false);
    }
  }

  function useBuiltInReview() {
    const pr = reviewAppPr();
    setReviewAppPr(null);
    setReviewError("");
    setReviewTarget(pr);
  }

  async function openUnavailablePrOnGithub() {
    const pr = reviewAppPr();
    setReviewAppPr(null);
    if (!pr) return;
    try { await invoke("open_pr", { url: pr.url }); }
    catch (cause) { toast.error(`Could not open pull request: ${cause instanceof Error ? cause.message : String(cause)}`); }
  }

  async function copyReviewPrompt() {
    const pr = selected();
    if (!pr) return;
    const prompt = `Review ${pr.repo}#${pr.number}: ${pr.title}\n\nOpen the diff with:\nquak review gh ${pr.repo}#${pr.number}\n\nGitHub URL: ${pr.url}\n\nInspect the changed files for correctness, regressions, security issues, and missing tests. Add actionable inline comments in Quak Review. Do not modify the codebase. Summarize findings and submit the review when finished.`;
    try {
      await navigator.clipboard.writeText(prompt);
      toast.success("Agent review prompt copied");
    } catch (cause) { toast.error(`Could not copy prompt: ${cause instanceof Error ? cause.message : String(cause)}`); }
  }

  async function loadAccounts() {
    try {
      const next = await invoke<GithubAccount[]>("github_accounts");
      setAccounts(next);
      const active = next.find((account) => account.active);
      if (active) setUser(active.username);
    } catch { setAccounts([]); }
  }

  async function switchAccount(username: string) {
    const account = accounts().find((item) => item.username === username);
    if (!account || account.active || accountSwitching()) return;
    setAccountSwitching(true);
    try {
      await invoke("github_switch_account", { username: account.username, hostname: account.hostname });
      setAccounts((current) => current.map((item) => ({ ...item, active: item.username === account.username && item.hostname === account.hostname })));
      setUser(account.username);
      await load(false);
      toast.success(`Switched to @${account.username}`);
    } catch (cause) { toast.error(`Could not switch GitHub account: ${cause instanceof Error ? cause.message : String(cause)}`); }
    finally { setAccountSwitching(false); }
  }

  async function copySelected() {
    const pr = selected();
    if (!pr) return;
    try {
      await navigator.clipboard.writeText(pr.url);
      toast.success("Pull-request URL copied");
    } catch (cause) {
      toast.error(`Could not copy URL: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }

  async function openReviewers(pr = selected()) {
    if (!pr || reviewersBusy()) return;
    const request = ++reviewerRequest;
    setReviewerPr(pr);
    setSelectedReviewers([]);
    setReviewerError("");
    setReviewersLoading(true);
    try {
      const options = await invoke<string[]>("list_reviewers", { repo: pr.repo });
      if (request === reviewerRequest) setReviewerOptions(options.filter((name) => name !== pr.author && !pr.requestedReviewers.includes(name)));
    } catch (cause) {
      if (request === reviewerRequest) setReviewerError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (request === reviewerRequest) setReviewersLoading(false);
    }
  }

  async function confirmReviewers() {
    const pr = reviewerPr();
    const reviewers = selectedReviewers();
    if (!pr || reviewersBusy()) return;
    setReviewersBusy(true);
    setReviewerError("");
    try {
      await invoke("request_reviewers", { pr, reviewers });
      setReviewerPr(null);
      toast.success(`Requested ${reviewers.length} reviewer${reviewers.length === 1 ? "" : "s"} for ${pr.repo}#${pr.number}`);
      await load(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setReviewerError(message);
      toast.error(`Could not request reviewers: ${message}`);
    } finally {
      setReviewersBusy(false);
    }
  }

  async function assignSelected() {
    const pr = selected();
    if (!pr) return;
    try {
      await invoke("assign_self", { pr });
      toast.success(`Assigned ${pr.repo}#${pr.number} to you`);
      await load(false);
    } catch (cause) {
      toast.error(`Could not assign pull request: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }

  async function submitReview(event: ReviewEvent, body: string, threadIds: string[], force: boolean) {
 const pr = reviewTarget();
 if (!pr || reviewBusy()) return;
 setReviewBusy(true); setReviewError("");
 try {
 const comments = threadIds.map((threadId) => {
 const comment = (pr.inlineComments ?? []).find((item) => (item.threadId ?? item.id) === threadId);
 return { path: comment?.path ?? "", line: comment?.line ?? null, body, threadId, inReplyTo: comment?.databaseId ?? null };
 });
 await invoke("submit_review", { repo: pr.repo, number: pr.number, event, body: body.trim() || null, comments, force });
 toast.success(`${event === "APPROVE" ? "Approved" : event === "REQUEST_CHANGES" ? "Requested changes on" : "Commented on"} ${pr.repo}#${pr.number}`);
 localStorage.removeItem(`quak.gh.review-body.${pr.id}`);
 setReviewTarget(null);
 await load(false);
 } catch (cause) {
 setReviewError(cause instanceof Error ? cause.message : String(cause));
 } finally { setReviewBusy(false); }
 }

 function requestReady(pr = selected()) {
    if (!pr) return;
    if (!pr.isDraft) { toast.show("Pull request is already ready for review", "info"); return; }
    setReadyError("");
    setReadyPr(pr);
  }

  async function confirmReady() {
    const pr = readyPr();
    if (!pr || readyBusy()) return;
    const eligibility = getMarkReadyEligibility(pr, { force: true });
    if (!eligibility.eligible) { setReadyError(eligibility.message ?? "Pull request cannot be marked ready"); return; }
    setReadyBusy(true);
    setReadyError("");
    try {
      await invoke("mark_pr_ready", { pr });
      toast.success(`Marked ${pr.repo}#${pr.number} ready for review`);
      setReadyPr(null);
      setNotice(`Marked #${pr.number} ready for review`);
      await load(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setReadyError(message);
      toast.error(`Could not mark ready: ${message}`);
    } finally {
      setReadyBusy(false);
    }
  }

  function requestMerge(pr = selected()) {
    if (!pr) return;
    if (pr.isDraft) { toast.show("Mark a draft pull request ready before merging", "info"); return; }
    setMergeError("");
    setMergePr(pr);
  }

  async function confirmMerge() {
    const pr = mergePr();
    if (!pr || mergeBusy()) return;
    const eligibility = getMergeEligibility(pr);
    if (!eligibility.eligible) { setMergeError(eligibility.blockers.map((blocker) => blocker.message).join(" ")); return; }
    setMergeBusy(true);
    setMergeError("");
    try {
      const strategy = await invoke<string>("merge_pr", { pr });
      setMergePr(null);
      setNotice(`Merged #${pr.number} using ${strategy}`);
      toast.success(`Merged ${pr.repo}#${pr.number} using ${strategy}`);
      await load(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setMergeError(message);
      toast.error(`Could not merge: ${message}`);
    } finally {
      setMergeBusy(false);
    }
  }

  function requestApproval(pr = selected()) {
    if (!pr) return;
    if (pr.isDraft) {
      setNotice(`Draft PR #${pr.number} cannot be approved`);
      toast.show("Draft pull requests cannot be approved", "info");
      return;
    }
    if (pr.author === user()) { toast.show("You cannot approve your own pull request", "info"); return; }
    setApprovalError("");
    setApprovalMessage(DEFAULT_APPROVAL_MESSAGE);
    setApprovalPr(pr);
  }

  async function confirmApproval() {
    const pr = approvalPr();
    if (!pr || approving()) return;
    setApproving(true);
    setApprovalError("");
    try {
      await invoke("approve_pr", { pr, message: approvalMessage() });
      setApprovalPr(null);
      setNotice(`Approved ${pr.repo}#${pr.number}`);
      toast.success(`Approved ${pr.repo}#${pr.number}`);
      await load(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setApprovalError(message);
      toast.error(`Could not approve: ${message}`);
    } finally {
      setApproving(false);
    }
  }

  function openLabels(pr = selected()) {
    if (!pr) return;
    const request = ++labelRequest;
    setLabelPr(pr);
    setSelectedLabels([]);
    setLabelOptions([]);
    setLabelError("");
    setLabelsLoading(true);
    void invoke<string[]>("list_labels", { repo: pr.repo }).then((labels) => {
      if (request === labelRequest) setLabelOptions(labels);
    }).catch((cause) => {
      if (request === labelRequest) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setLabelError(message);
        toast.error(`Could not load labels: ${message}`);
      }
    }).finally(() => {
      if (request === labelRequest) setLabelsLoading(false);
    });
  }

  function closeLabels() {
    if (labelsBusy()) return;
    labelRequest++;
    setLabelPr(null);
  }

  async function confirmLabels() {
    const pr = labelPr();
    if (!pr || labelsBusy()) return;
    const labels = selectedLabels().slice().sort();
    if (!labels.length) { setLabelError("Select at least one label."); return; }
    setLabelsBusy(true);
    setLabelError("");
    try {
      await invoke("add_labels", { pr, labels });
      setLabelPr(null);
      setNotice(`Added ${labels.length} label${labels.length === 1 ? "" : "s"} to ${pr.repo}#${pr.number}`);
      toast.success(`Added ${labels.length} label${labels.length === 1 ? "" : "s"} to ${pr.repo}#${pr.number}`);
      await load(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setLabelError(message);
      toast.error(`Could not add labels: ${message}`);
    } finally {
      setLabelsBusy(false);
    }
  }

  function runSequenceAction(action: string) {
    if (action === "first") { const first = navigablePrs()[0]; if (first) setSelectedId(first.id); }
    else if (action === "next-tab") cycleSection(1);
    else if (action === "previous-tab") cycleSection(-1);
    else if (action === "refresh") void load();
    else if (action === "open") void openSelected();
    else if (action === "actions") { setPaletteScope("action"); setPaletteOpen(true); }
    else if (action === "approve") requestApproval();
    else if (action === "merge") requestMerge();
  }

  function handleSequence(event: KeyboardEvent): boolean {
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    const bindings = { ...DEFAULT_SEQUENCES, ...(config()?.shortcutSequences ?? {}) };
    const entries = Object.entries(bindings).flatMap(([action, sequences]) => sequences.map((sequence) => [action, sequence] as const));
    const next = pendingSequence ? `${pendingSequence} ${event.key}` : event.key;
    if (!pendingSequence && !entries.some(([, sequence]) => sequence.split(" ")[0] === next)) return false;
    event.preventDefault();
    if (sequenceTimer) window.clearTimeout(sequenceTimer);
    const exact = entries.find(([, sequence]) => sequence === next);
    if (exact) {
      pendingSequence = "";
      setNotice("");
      runSequenceAction(exact[0]);
      return true;
    }
    if (entries.some(([, sequence]) => sequence.startsWith(`${next} `))) {
      pendingSequence = next;
      setNotice(`${next} …`);
      sequenceTimer = window.setTimeout(() => { pendingSequence = ""; setNotice(""); }, 1200);
    } else {
      pendingSequence = "";
      setNotice("");
    }
    return true;
  }

  function onKeyDown(event: KeyboardEvent) {
    if (paletteOpen() || helpOpen() || settingsOpen() || approvalPr() || labelPr() || reviewerPr() || readyPr() || mergePr() || reviewTarget() || reviewAppPr() || queryOpen()) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (handleSequence(event)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) {
      if ((event.metaKey || event.ctrlKey) && event.key === ",") { event.preventDefault(); setSettingsOpen(true); }
    else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p") { event.preventDefault(); setPaletteScope("all"); setPaletteOpen(true); }
      else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "r") { event.preventDefault(); void load(); }
      else if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); void openSelected(); }
      else if (event.key === "[") { event.preventDefault(); cycleSection(-1); }
      else if (event.key === "]" || event.key.toLowerCase() === "g") { event.preventDefault(); cycleSection(1); }
      return;
    }
    const key = event.key;
    if (key === "j" || key === "ArrowDown") { event.preventDefault(); move(1); }
    else if (key === "k" || key === "ArrowUp") { event.preventDefault(); move(-1); }
    else if (key === "G") { event.preventDefault(); const last = navigablePrs().at(-1); if (last) setSelectedId(last.id); }
    else if (key === "h" || key === "l" || key === "[" || key === "]") { event.preventDefault(); cycleSection(key === "h" || key === "[" ? -1 : 1); }
    else if (key === "K") { event.preventDefault(); setPaletteScope("action"); setPaletteOpen(true); }
    else if (key === "o") { event.preventDefault(); void openSelected(); }
    else if (key === "a") { event.preventDefault(); requestApproval(); }
 else if (key === "v") { event.preventDefault(); setReviewError(""); setReviewTarget(selected() ?? null); }
    else if (key === "V") { event.preventDefault(); void openInReviewApp(); }
    else if (key === "L") { event.preventDefault(); openLabels(); }
    else if (key === "R") { event.preventDefault(); requestReady(); }
    else if (key === "m") { event.preventDefault(); requestMerge(); }
    else if (key === "i") { event.preventDefault(); void assignSelected(); }
    else if (key === "r") { event.preventDefault(); void load(); }
    else if (key === "p") { event.preventDefault(); setPreview((value) => !value); }
    else if (key === "/") { event.preventDefault(); setQueryDraft(""); setQueryOpen(true); setMode("INSERT"); }
    else if (key === "x") { event.preventDefault(); setFilter(""); list?.focus(); }
    else if (key === "f") { event.preventDefault(); toggleFold(); }
    else if (key === "Y") { event.preventDefault(); void copyReviewPrompt(); }
 else if (key === "y") { event.preventDefault(); void copySelected(); }
    else if (key === "Enter") { event.preventDefault(); void openSelected(); }
    else if (key === "Escape") { event.preventDefault(); setSelectedId("__none__"); }
    else if (key === "?") { event.preventDefault(); setHelpOpen(true); }
    else if (/^[1-9]$/.test(key)) {
      const section = sections()[Number(key) - 1];
      if (section) selectSection(section.id);
    }
  }

  const paletteItems = createMemo<CommandPaletteItem[]>(() => [
    ...sections().map((section, index) => ({
      id: `section:${section.id}`, scope: "queue", icon: "list" as const,
      title: `Open ${section.label}`, meta: `${section.queries.join(" · ")}`,
      keys: String(index + 1), run: () => selectSection(section.id),
    })),
    ...visiblePrs().map((pr) => ({
      id: `pr:${pr.id}`, scope: "pull-request", icon: checkIcon(pr),
      title: `#${pr.number} ${pr.title}`, meta: `${pr.repo} · ${pr.author}`,
      run: () => { setSelectedId(pr.id); setPreview(true); },
    })),
    { id: "sync", scope: "action", icon: "refresh", title: "Sync pull requests", meta: "Refresh every queue", keys: "r", run: () => void load() },
    ...(selected() && selected()!.author !== user() ? [{ id: "approve", scope: "action", icon: "check" as const, title: "Approve selected PR", meta: "Approve with an optional message", keys: "a", run: () => requestApproval() }] : []),
 { id: "review", scope: "action", icon: "comment" as const, title: "Submit a review", meta: "Comment, approve, or request changes", keys: "v", disabled: !selected(), run: () => { setReviewError(""); setReviewTarget(selected() ?? null); } },
    { id: "quak-review", scope: "action", icon: "pullRequest", title: "Open in quak review", meta: "Inspect the selected diff", keys: "Shift+V", disabled: !selected(), run: () => void openInReviewApp() },
    { id: "agent-prompt", scope: "action", icon: "copy", title: "Copy agent review prompt", meta: "Copy instructions and the review command", keys: "Shift+Y", disabled: !selected(), run: () => void copyReviewPrompt() },
    { id: "labels", scope: "action", icon: "tag", title: "Add labels to selected PR", meta: "Choose one or more labels", keys: "Shift+L", run: () => openLabels() },
    ...(selected()?.isDraft ? [{ id: "ready", scope: "action", icon: "checkCircle" as const, title: "Mark selected PR ready for review", meta: "Remove draft status", keys: "Shift+R", run: () => requestReady() }] : [{ id: "merge", scope: "action", icon: "checkCircle" as const, title: "Merge selected PR with GitHub", meta: "Merge when all requirements pass", keys: "m", disabled: !selected(), run: () => requestMerge() }]),
    { id: "reviewers", scope: "action", icon: "users", title: "Request reviewers", meta: "Choose people or teams", run: () => openReviewers() },
    { id: "assign", scope: "action", icon: "user", title: "Assign selected PR to me", meta: "Add yourself as an assignee", keys: "i", run: () => void assignSelected() },
    { id: "fold", scope: "action", icon: "list", title: "Fold or unfold selected repository", meta: "Inbox", keys: "f", run: toggleFold },
    { id: "preview", scope: "action", icon: "panel-right", title: "Toggle PR preview", meta: "Workspace", keys: "p", run: () => { setPreview((value) => !value); } },
    { id: "open", scope: "action", icon: "external", title: "Open selected PR", meta: "Browser", keys: "o", run: openSelected },
  ]);

  function onPreviewKey(event: KeyboardEvent) {
    if (paletteOpen() || helpOpen() || settingsOpen() || approvalPr() || labelPr() || reviewerPr() || readyPr() || mergePr() || reviewTarget() || reviewAppPr() || queryOpen()) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (!preview() || !previewBody) return;
    const key = event.key.toLowerCase();
    const modified = event.ctrlKey && !event.metaKey && !event.altKey;
    const direction = modified ? (key === "j" ? 1 : key === "k" ? -1 : 0) : 0;
    if (!direction) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const max = Math.max(0, previewBody.scrollHeight - previewBody.clientHeight);
    previewBody.scrollTop = Math.max(0, Math.min(max, previewBody.scrollTop + direction * 48));
  }

  const refreshOnFocus = () => {
    if (document.visibilityState === "visible") void load(false, true);
  };

  onMount(() => {
    void getGhTransport().getVersion().then((version) => setAppVersion(betaChannelVersion(version))).catch(() => undefined);
    if (!("__TAURI_INTERNALS__" in window)) {
      try {
        const selection = parseGhBrowserSelection(window.location.search);
        if (selection) pendingDeepLink = selection;
      } catch (cause) {
        toast.error(`Invalid quak gh selection: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    }
    void load(false);
    void loadAccounts();
    window.addEventListener("keydown", onPreviewKey, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("quak:gh-open", deepLinkEvent);
    if (!(window as any).__QUAK_E2E__ && "__TAURI_INTERNALS__" in window) {
      void (async () => {
        const { getCurrent, onOpenUrl } = await import("@tauri-apps/plugin-deep-link");
        if (stopped) return;
        unlistenDeepLink = await onOpenUrl((urls) => urls.forEach(handleDeepLink));
        (await getCurrent())?.forEach((url) => {
          const link = parseGhDeepLink(url);
          const target = prs().find((pr) => pr.repo === link.repo && pr.number === link.number);
          if (target) selectDeepLinkedPr(target);
          else { pendingDeepLink = link; if (!loading()) void load(false); }
        });
      })();
    }
    const scheduleRefresh = () => {
      if (stopped) return;
      refreshTimer = window.setTimeout(async () => {
        await load(false, true);
        scheduleRefresh();
      }, 60_000);
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    scheduleRefresh();
    clockTimer = window.setInterval(() => setClockTick((value) => value + 1), 1000);
  });
  onCleanup(() => {
    stopped = true;
    refreshPending = false;
    refreshPendingForce = false;
    if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    if (clockTimer !== undefined) window.clearInterval(clockTimer);
    document.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("focus", refreshOnFocus);
    document.removeEventListener("visibilitychange", refreshOnFocus);
    window.removeEventListener("quak:gh-open", deepLinkEvent);
    unlistenDeepLink?.();
  });

  createEffect(() => {
    try { localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ sectionId: sectionId(), foldedGroups: foldedGroups() })); }
    catch { /* Storage can be disabled without breaking the inbox. */ }
  });

  createEffect(() => {
    if (selected()) setSelectedId(selected()!.id);
  });

  return (
    <div class="gh-app">
      <nav class="gh-compact-rail" aria-label="Compact inbox queues">
        <QuakLogo class="gh-compact-logo" label="quak" />
        <For each={sections()}>
          {(section) => <button type="button" aria-label={`Open ${section.label}`} aria-current={currentSection().id === section.id ? "page" : undefined} title={section.label} onClick={() => selectSection(section.id)}><span aria-hidden="true">{section.icon || section.label.slice(0, 1)}</span><span class="gh-rail-count">{prs().filter((pr) => pr.sectionIds.includes(section.id)).length}</span></button>}
        </For>
        <span class="gh-compact-spacer" />
        <button type="button" aria-label="Sync pull requests" title="Sync" onClick={() => void load()}><Icon name="refresh" size={16} /></button>
        <button type="button" aria-label="Keyboard shortcuts" title="Shortcuts" onClick={() => setHelpOpen(true)}>?</button>
      </nav>
      <header class="gh-topbar" onMouseDown={startWindowDrag}>
        <div class="gh-brand">
          <QuakLogo class="gh-wordmark" label="quak" />
          <ProductLabel>gh</ProductLabel>
          <span class="gh-divider">/</span>
          <Show when={user()}><span class="gh-sync-dot" role="status" aria-label="GitHub synced" /><Show when={accounts().length > 1} fallback={<span class="gh-user">@{user()}</span>}><select class="gh-account-select" aria-label="GitHub account" value={user()} disabled={accountSwitching()} onChange={(event) => void switchAccount(event.currentTarget.value)}><For each={accounts()}>{(account) => <option value={account.username}>@{account.username}</option>}</For></select></Show><Show when={organization()}><span class="gh-product">{organization()}</span></Show></Show>
        </div>
        <span class="gh-sync-summary" title={syncError() || "GitHub sync summary"}>{syncSummary()}</span>
      </header>

      <div class={`gh-workspace ${preview() ? "" : "preview-hidden"}`}>
        <main class="gh-main">
          <div class="gh-tabs-actions">
            <ContextTabs
              class="gh-tabs"
              label="Inbox queues"
              tabs={sections().map((section, index) => ({
                id: section.id,
                label: section.label,
                icon: "list",
                shortcut: String(index + 1),
                badge: sectionResults().filter((result) => result.id === section.id).reduce((sum, result) => sum + result.count, 0),
              }))}
              active={currentSection().id}
              onChange={selectSection}
            />
            <div class="gh-actions">
              <Button size="sm" icon="refresh" aria-label="Sync pull requests" title="Sync pull requests" onClick={() => void load()} loading={loading()}><Kbd keys="r" /></Button>
              <Button size="sm" icon="bolt" aria-label="Actions" title="Actions" onClick={() => setPaletteOpen(true)}><Kbd keys="K" /></Button>
              <Button size="sm" icon="panel-right" aria-label="Toggle PR preview" title="Toggle PR preview" aria-pressed={preview()} onClick={() => setPreview((value) => !value)}><Kbd keys="p" /></Button>
        <IconButton icon="settings" size="sm" label="Settings" aria-label="Settings" onClick={() => setSettingsOpen(true)} />
            </div>
          </div>
          <div class="gh-query">
            <span>QUERY</span>
            <input ref={filterInput} readOnly tabIndex={-1} value={filter() || currentSection().queries.join(" OR ")} onClick={() => { setQueryDraft(filter()); setQueryOpen(true); }} onBlur={() => setMode("NORMAL")} placeholder="Filter pull requests" aria-label="GitHub search query" />
            <Kbd keys="/" size="sm" />
          </div>
          <div ref={list} class="gh-pr-list" tabindex={0} role="listbox" aria-label="Pull requests">
            <Show when={!loading() || prs().length} fallback={<div class="gh-empty"><Icon name="refresh" size={24} /><h2>Loading pull requests</h2><p>Querying GitHub through gh.</p></div>}>
              <Show when={!error()} fallback={<div class="gh-empty gh-error"><Icon name="warning" size={24} /><h2>GitHub unavailable</h2><p>{error()}</p><Button onClick={() => void load()}>Retry</Button></div>}>
                <Show when={visiblePrs().length} fallback={<div class="gh-empty"><Icon name="check" size={24} /><h2>Inbox zero</h2><p>No open pull requests match this queue.</p></div>}>
                  <For each={groups()}>
                    {([repo, items, foldId]) => (
                      <section class="gh-repo-group">
                        <button type="button" class="gh-repo-heading" tabIndex={-1} disabled={currentSection().id !== "review" && currentSection().view !== "stacked"} aria-expanded={!foldedGroups()[groupKey(repo, foldId)]} onClick={() => toggleGroup(repo, items, foldId)}><span><span aria-hidden="true">{foldedGroups()[groupKey(repo, foldId)] ? "▸ " : "▾ "}</span>{repo}</span><span>{items.length} pull requests</span></button>
                        <Show when={!foldedGroups()[groupKey(repo, foldId)]}>
                        <For each={items}>
                          {(pr) => (
                            <button type="button" role="option" aria-selected={selected()?.id === pr.id} data-pr-id={pr.id} tabIndex={-1} class="gh-pr-row" onClick={() => { setSelectedId(pr.id); setPreview(true); }} onDblClick={openSelected}>
                              <span class="gh-pr-main">
                                <span class="gh-pr-heading">
                                  <span class={`gh-pr-icon ${pr.isDraft ? "draft" : ""}`}><Icon name="pullRequest" size={16} /></span>
                                  <span class="gh-pr-title" title={pr.title}>{pr.title}<Show when={pr.isDraft}><em>draft</em></Show></span>
                                </span>
                                <span class="gh-pr-meta">
                                  <span class="gh-pr-number">#{pr.number}</span>
                                  <span class="gh-pr-author">{pr.author}</span>
                                  <span class="gh-pr-age">{relativeTime(pr.updatedAt)}</span>
                                  <Show when={currentSection().id === "mine" && pr.reviewRequestedAt && pr.requestedReviewers.length}><span class="gh-pr-requested">review {relativeTime(pr.reviewRequestedAt!)}</span></Show>
                                  <Show when={currentSection().id === "mine" && pr.unresolvedThreads > 0}><span class="gh-pr-threads" title={(pr.unresolvedThreadAuthors ?? []).join(", ") || "Unresolved review threads"}>◌ {pr.unresolvedThreads}</span></Show>
                                  <Show when={(pr.approvedBy.length > 0 || pr.reviewDecision === "APPROVED") && !["Approved", "Ready to merge"].includes(statusFor(pr).text)}><span class="gh-pr-approved-by" title={pr.approvedBy.join(", ") || "Review approved"}>✓ approved</span></Show>
                                </span>
                              </span>
                              <span class="gh-pr-status">
                                <span class={`gh-pr-review ${statusFor(pr).tone} ${checksRunning(pr) ? "running" : ""}`} title={pr.approvedBy.length ? `Approved by ${pr.approvedBy.join(", ")}` : undefined}><Show when={!checksRunning(pr)}><Icon name={statusFor(pr).icon} size={13} /></Show>{statusFor(pr).text}</span>
                                <Show when={pr.checkCounts.total > 0}><span class={`gh-pr-ci ${pr.checkCounts.failed > 0 ? "failed" : checksRunning(pr) ? "running" : "passed"}`}><Show when={checksRunning(pr)}><Icon name="refresh" size={11} class="gh-ci-spinner" /></Show>{pr.checkCounts.passed}/{pr.checkCounts.total} CI</span></Show>
                              </span>
                            </button>
                          )}
                        </For>
                        </Show>
                      </section>
                    )}
                  </For>
                </Show>
              </Show>
            </Show>
          </div>
        </main>
        <Show when={preview()}>
          <aside class="gh-preview" aria-label="Pull request preview" tabIndex={0} onKeyDown={(event) => {
          if (event.key === "j" || event.key === "k") { event.preventDefault(); event.stopPropagation(); event.currentTarget.scrollBy({ top: event.key === "j" ? 80 : -80 }); }
          else if (event.key === "f") { event.preventDefault(); event.stopPropagation(); list?.focus(); }
          else if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); void openSelected(); }
        }}>
            <div class="gh-preview-header"><div><span class="gh-eyebrow">PR PREVIEW</span><strong>{selected() ? `#${selected()!.number}` : "—"}</strong></div><span class="gh-preview-actions"><Show when={selected()}>{(pr) => <IconButton icon="pullRequest" label="Open in quak review" onClick={() => void openInReviewApp(pr())} disabled={reviewAppOpening()} />}</Show><Button icon="close" aria-label="Hide PR preview" onClick={() => setPreview(false)} /></span></div>
            <Show when={selected()} fallback={<div class="gh-empty"><p>Select a pull request.</p></div>}>
              {(pr) => <div ref={previewBody} class="gh-preview-body">
                <div class="gh-preview-title"><h1>{pr().title}</h1><span class="gh-preview-repo">{pr().headRef || "branch"} → {pr().baseRef || "main"}</span></div>
                <div class="gh-preview-stats">
                  <div><span>Files</span><strong>{pr().changedFiles}</strong></div>
                  <div><span>Additions</span><strong class="gh-additions">+{pr().additions}</strong></div>
                  <div><span>Deletions</span><strong class="gh-deletions">−{pr().deletions}</strong></div>
                </div>
                <section class="gh-preview-section">
                  <div class="gh-section-heading"><span class="gh-eyebrow">DESCRIPTION</span><span class="gh-md-badge">MD</span></div>
                  <div class="gh-description-box"><MarkdownRenderer source={pr().body || "_No description provided._"} theme={appearance.resolved()} colorTheme={appearance.settings().colorTheme} onLinkClick={openExternalLink} /></div>
                  <Show when={pr().labels.length}><div class="gh-pr-labels"><For each={pr().labels}>{(label) => <span>{label}</span>}</For></div></Show>
                </section>
                <section class="gh-preview-section">
                  <span class="gh-eyebrow">CHECKS & REVIEW</span>
                  <div class="gh-review-row"><span>CI / Build & Test</span><span class={`gh-check-status ${pr().checks === "SUCCESS" ? "passing" : ""}`}><Show when={checksRunning(pr())}><Icon name="refresh" size={12} class="gh-ci-spinner" /></Show>{pr().checkCounts.total ? `${pr().checkCounts.passed}/${pr().checkCounts.total} · ` : ""}{pr().checkCounts.failed > 0 ? "CI failing" : pr().checks === "SUCCESS" ? "Passing" : pr().checks}</span></div>
                  <div class="gh-review-row"><span>Author</span><strong>{pr().author}</strong></div>
                  <div class="gh-review-row"><span>Updated</span><strong>{formatDate(pr().updatedAt)}</strong></div>
                  <Show when={pr().approvedBy.length}><div class="gh-review-row"><span>Approved by</span><strong>{pr().approvedBy.join(", ")}</strong></div></Show>
                  <Show when={pr().changesBy.length}><div class="gh-review-row"><span>Changes requested by</span><strong>{pr().changesBy.join(", ")}</strong></div></Show>
                  <Show when={pr().requestedReviewers.length}><div class="gh-review-row"><span>Reviewers</span><strong>{pr().requestedReviewers.join(", ")}</strong></div></Show>
                </section>
                <Show when={pr().comments.length}><section class="gh-preview-section gh-comments"><span class="gh-eyebrow">COMMENTS</span><For each={pr().comments}>{(comment) => <article><MarkdownRenderer source={comment} theme={appearance.resolved()} colorTheme={appearance.settings().colorTheme} compact onLinkClick={openExternalLink} /></article>}</For></section></Show>
              </div>}
            </Show>
          </aside>
        </Show>
      </div>
      <footer class="gh-statusbar"><div><span class="gh-mode">{mode()}</span><span>PR {visiblePrs().length ? selectedIndex() + 1 : 0}/{visiblePrs().length}{selected() ? ` • #${selected()!.number}` : ""}</span><span class={syncError() ? "gh-sync-error" : "gh-ready"}>{syncError() || (loading() ? "Syncing…" : notice() || "Ready")}</span></div><div><span><Kbd keys="h/l" size="sm" /> tabs</span><span><Kbd keys="j/k" size="sm" /> navigate</span><span><Kbd keys="K" size="sm" /> actions</span><span><Kbd keys="y" size="sm" /> copy</span><span><Kbd keys="?" size="sm" /> help</span><span class="gh-clock">{new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span></div></footer>
      <ApprovalDialog pr={approvalPr()} message={approvalMessage()} busy={approving()} error={approvalError()} onMessage={setApprovalMessage} onCancel={() => { if (!approving()) setApprovalPr(null); }} onConfirm={confirmApproval} />
      <MultiSelectDialog
        open={Boolean(labelPr())}
        title={labelPr() ? `Add labels · ${labelPr()!.repo}#${labelPr()!.number}` : "Add labels"}
        options={labelOptions()}
        selected={selectedLabels()}
        onToggle={(label) => setSelectedLabels((current) => current.includes(label) ? current.filter((item) => item !== label) : [...current, label])}
        onClose={closeLabels}
        onConfirm={confirmLabels}
        confirmLabel="Add labels"
        searchLabel="Labels"
        placeholder="Filter labels..."
        emptyText="No matching labels."
        loading={labelsLoading()}
        busy={labelsBusy()}
        error={labelError()}
      />
      <ConfirmModal
        open={Boolean(readyPr())}
        title="Ready for review"
        confirmLabel="Mark ready"
        busy={readyBusy()}
        onClose={() => { if (!readyBusy()) setReadyPr(null); }}
        onConfirm={confirmReady}
        showClose
      >
        <p class="gh-ready-copy">Mark {readyPr()?.repo}#{readyPr()?.number} as ready for review? This removes its draft status.<Show when={readyPr()?.reviewDecision === "CHANGES_REQUESTED"}> Changes were requested; confirming explicitly overrides that review state.</Show></p>
        <Show when={readyError()}><p class="gh-ready-error" role="alert">{readyError()}</p></Show>
      </ConfirmModal>
      <ConfirmModal
        open={Boolean(mergePr())}
        title={mergePr() ? `Merge #${mergePr()!.number}?` : "Merge pull request"}
        confirmLabel="Merge"
        busy={mergeBusy()}
        onClose={() => { if (!mergeBusy()) setMergePr(null); }}
        onConfirm={confirmMerge}
      >
        <p class="gh-ready-copy">{mergePr()?.title}<br />This merges into {mergePr()?.baseRef} using the repository's preferred available merge strategy.</p>
        <Show when={mergeEligibility()?.blockers.length}><ul class="gh-merge-blockers"><For each={mergeEligibility()?.blockers ?? []}>{(blocker) => <li>{blocker.message}</li>}</For></ul></Show>
        <Show when={mergeError()}><p class="gh-ready-error" role="alert">{mergeError()}</p></Show>
      </ConfirmModal>
      <Modal open={Boolean(reviewAppPr())} title="quak review is unavailable" width={480} onClose={() => setReviewAppPr(null)}>
        <div class="gh-review-app-fallback">
          <p>quak review is not installed or could not be opened. Your inbox selection has not changed.</p>
          <Show when={reviewAppPr()}>{(pr) => <p><strong>{pr().repo}#{pr().number}</strong></p>}</Show>
          <Show when={reviewAppError()}><p class="gh-ready-error">{reviewAppError()}</p></Show>
          <div class="modal-footer">
            <Button onClick={() => setReviewAppPr(null)}>Cancel</Button>
            <Button onClick={() => void openUnavailablePrOnGithub()}>Open on GitHub</Button>
            <Button variant="primary" onClick={useBuiltInReview}>Use GitHub review</Button>
          </div>
        </div>
      </Modal>
      <ReviewDialog pr={reviewTarget()} busy={reviewBusy()} error={reviewError()} onClose={() => { if (!reviewBusy()) setReviewTarget(null); }} onSubmit={(event, body, threads, force) => void submitReview(event, body, threads, force)} />
      <Show when={reviewerPr()}>
  <MultiSelectDialog
    open={Boolean(reviewerPr())}
    title={reviewerPr() ? `Request reviewers · ${reviewerPr()!.repo}#${reviewerPr()!.number}` : "Request reviewers"}
    options={reviewerOptions()}
    selected={selectedReviewers()}
    loading={reviewersLoading()}
    busy={reviewersBusy()}
    error={reviewerError()}
    confirmLabel="Request reviewers"
    searchLabel="Reviewers"
    placeholder="Filter reviewers..."
    emptyText="No matching reviewers."
    onToggle={(reviewer) => setSelectedReviewers((current) => current.includes(reviewer) ? current.filter((item) => item !== reviewer) : [...current, reviewer])}
    onConfirm={confirmReviewers}
    onClose={() => { reviewerRequest++; setReviewerPr(null); }}
  />
</Show>
<SettingsModal open={settingsOpen()} onClose={() => { setSettingsOpen(false); list?.focus(); }} settings={appearance.settings} resolved={appearance.resolved} onUpdate={appearance.update} currentVersion={appVersion()} />
    <ToastHost toaster={toast} />
    <UpdateNotice currentVersion={appVersion()} />
      <CommandPalette open={paletteOpen()} initialScope={paletteScope()} searchable width={672} onClose={() => setPaletteOpen(false)} items={paletteItems()} scopes={[{ id: "all", label: "All" }, { id: "queue", label: "Queues" }, { id: "pull-request", label: "Pull requests" }, { id: "action", label: "Actions" }]} placeholder="Jump to queue, pull request, or action..." />
      <Modal open={queryOpen()} title="Filter pull requests" onClose={() => { setQueryOpen(false); setMode("NORMAL"); list?.focus(); }} width={480}>
        <Input label="Filter" value={queryDraft()} onInput={(event) => setQueryDraft(event.currentTarget.value)} data-autofocus placeholder="Number, label, branch, reviewer, or text" onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); setFilter(queryDraft()); setQueryOpen(false); setMode("NORMAL"); list?.focus(); }
          else if (event.key === "x" && !queryDraft()) { event.preventDefault(); setFilter(""); setQueryOpen(false); list?.focus(); }
        }} />
        <div class="modal-footer"><Button onClick={() => { setQueryOpen(false); list?.focus(); }}>Cancel <Kbd keys="Esc" /></Button><Button variant="primary" onClick={() => { setFilter(queryDraft()); setQueryOpen(false); list?.focus(); }}>Apply <Kbd keys="Enter" /></Button></div>
      </Modal>
      <Modal open={helpOpen()} title="quak gh keyboard" onClose={() => setHelpOpen(false)} width={480}><div class="gh-help"><p><Kbd keys="j/k" /> Move between pull requests</p><p><Kbd keys="g/G" /> First / last pull request</p><p><Kbd keys="1-9" /> Switch inbox queue</p><p><Kbd keys="h/l" /> Previous / next queue</p><p><Kbd keys="/" /> Filter pull requests</p><p><Kbd keys="r" /> Sync from GitHub</p><p><Kbd keys="a" /> Approve selected pull request</p><p><Kbd keys="v" /> Submit a GitHub review</p><p><Kbd keys="Shift+V" /> Open in quak review</p><p><Kbd keys="Shift+L" /> Add labels to selected pull request</p><p><Kbd keys="i" /> Assign selected pull request to me</p><p><Kbd keys="Shift+R" /> Mark a draft pull request ready for review</p><p><Kbd keys="m" /> Merge using repository policy</p><p><Kbd keys="p" /> Toggle preview</p><p><Kbd keys="o" /> Open selected PR</p><p><Kbd keys="Cmd+P" /> Command palette</p><p><Kbd keys="K" /> PR actions</p><p><Kbd keys="Esc" /> Close dialog or clear filter</p></div></Modal>
    </div>
  );
}

import type { IconName } from "@quak/ui";
import type { PullRequest } from "./types";

export interface PrDisplayStatus {
  text: string;
  icon: IconName;
  tone: "dim" | "green" | "red" | "orange" | "yellow";
  showCi: boolean;
}

export function resolvePrStatus(pr: PullRequest, review: boolean): PrDisplayStatus {
  let result: Omit<PrDisplayStatus, "showCi">;
  if (pr.isDraft) result = { text: "Draft", icon: "pullRequest", tone: "dim" };
  else if (pr.mergeable === "CONFLICTING") result = { text: "Conflicts", icon: "warning", tone: "red" };
  else if (pr.checkCounts.failed > 0) result = { text: review ? "CI failing" : `${pr.checkCounts.failed} check${pr.checkCounts.failed === 1 ? "" : "s"} failing`, icon: "warning", tone: "red" };
  else if (pr.checkCounts.running > 0) result = { text: "CI running", icon: "refresh", tone: "orange" };
  else if (pr.reviewDecision === "CHANGES_REQUESTED") result = { text: "Changes requested", icon: "comment", tone: "red" };
  else if (pr.mergeable === "MERGEABLE" && pr.mergeStateStatus === "CLEAN" && pr.unresolvedThreads === 0) result = { text: "Ready to merge", icon: "checkCircle", tone: "green" };
  else if (pr.reviewDecision === "REVIEW_REQUIRED") result = { text: "Needs review", icon: "eye", tone: "yellow" };
  else if (pr.mergeStateStatus === "BLOCKED") result = { text: "Blocked", icon: "clock", tone: "yellow" };
  else if (pr.mergeStateStatus === "BEHIND") result = { text: "Behind base", icon: "pullRequest", tone: "yellow" };
  else if (pr.mergeStateStatus === "UNKNOWN") result = { text: "Checking mergeability", icon: "refresh", tone: "orange" };
  else if (pr.approvedBy.length > 0 || pr.reviewDecision === "APPROVED") result = { text: "Approved", icon: "checkCircle", tone: "green" };
  else if (review) result = { text: "Ready for review", icon: "pullRequest", tone: "green" };
  else result = { text: "Ready to merge", icon: "checkCircle", tone: "green" };
  return { ...result, showCi: pr.checkCounts.total > 0 && !["refresh", "warning", "checkCircle"].includes(result.icon) };
}

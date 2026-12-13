export interface ReviewSection {
  id: string;
  label: string;
  queries: string[];
  query: string | null;
  view: "grouped" | "flat" | "stacked";
  icon: string | null;
}

export interface ReviewConfig {
  path: string;
  sections: ReviewSection[];
  shortcuts?: Record<string, string[]>;
  shortcutSequences?: Record<string, string[]>;
  commandHints?: Record<string, string>;
}

export interface PullRequest {
  id: string;
  repo: string;
  number: number;
  title: string;
  author: string;
  headRef: string;
  baseRef: string;
  state: string;
  isDraft: boolean;
  mergeable: string;
  mergeStateStatus: string;
  reviewDecision: string;
  unresolvedThreads: number;
  unresolvedThreadAuthors?: string[];
  reviewRequestedAt?: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  commentsCount: number;
  comments: string[];
  labels: string[];
  inlineComments?: Array<{ id: string; databaseId?: number | null; threadId?: string | null; path: string; line?: number | null; body: string; author?: string | null }>;
  mergeQueuePosition?: number | null;
  potentialCommitOid?: string | null;
  headRepositoryOwnerLogin?: string | null;
  checks: string;
  checkCounts: { passed: number; failed: number; running: number; cancelled: number; total: number };
  approvedBy: string[];
  changesBy: string[];
  requestedReviewers: string[];
  url: string;
  createdAt: string;
  updatedAt: string;
  body: string;
  sectionIds: string[];
}

export interface SectionResult {
  id: string;
  label: string;
  count: number;
  failed: boolean;
  error: string | null;
}

export interface SearchResult {
  prs: PullRequest[];
  sections: SectionResult[];
}

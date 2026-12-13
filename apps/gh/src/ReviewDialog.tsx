import { createSignal, createEffect, createMemo, on, For, Show } from "solid-js";
import { ConfirmModal, Select, Textarea } from "@quak/ui";
import { getReviewSubmissionEligibility, type ReviewEvent } from "./reviewWorkflow";
import type { PullRequest } from "./types";

interface Props {
  pr: PullRequest | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (event: ReviewEvent, body: string, threadIds: string[], force: boolean) => void;
}

export function ReviewDialog(props: Props) {
  const [event, setEvent] = createSignal<ReviewEvent>("COMMENT");
  const [body, setBody] = createSignal("");
  const [force, setForce] = createSignal(false);
  const [threads, setThreads] = createSignal<string[]>([]);
  createEffect(on(() => props.pr?.id, () => {
    setEvent("COMMENT"); setForce(false); setThreads([]);
    setBody(props.pr ? localStorage.getItem(`quak.gh.review-body.${props.pr.id}`) ?? "" : "");
  }));
  const eligibility = createMemo(() => props.pr ? getReviewSubmissionEligibility(props.pr, { event: event(), body: body() }, { force: force() }) : null);
  return <ConfirmModal open={Boolean(props.pr)} title={props.pr ? `Review ${props.pr.repo}#${props.pr.number}` : "Review pull request"} confirmLabel="Submit review" busy={props.busy} onClose={props.onClose} onConfirm={() => { if (eligibility()?.eligible) props.onSubmit(event(), body(), threads(), force()); }} width={480}>
    <div class="gh-review-form">
      <Select label="Review event" value={event()} options={[{ value: "COMMENT", label: "Comment" }, { value: "APPROVE", label: "Approve" }, { value: "REQUEST_CHANGES", label: "Request changes" }]} onChange={(value) => setEvent(value as ReviewEvent)} />
      <Textarea label="Review body" value={body()} placeholder={event() === "REQUEST_CHANGES" ? "Explain the required changes..." : "Leave a review comment..."} onInput={(event) => { setBody(event.currentTarget.value); if (props.pr) localStorage.setItem(`quak.gh.review-body.${props.pr.id}`, event.currentTarget.value); }} />
      <Show when={(props.pr?.inlineComments ?? []).length}>
        <div class="gh-inline-replies"><strong>Reply to review threads</strong><For each={props.pr?.inlineComments ?? []}>{(comment) => <label class="gh-review-checkbox"><input type="checkbox" checked={threads().includes(comment.threadId ?? comment.id)} onChange={() => setThreads((current) => current.includes(comment.threadId ?? comment.id) ? current.filter((id) => id !== (comment.threadId ?? comment.id)) : [...current, comment.threadId ?? comment.id])} /><span>{`${comment.path}${comment.line ? `:${comment.line}` : ""} — ${comment.body}`}</span></label>}</For></div>
      </Show>
      <Show when={eligibility()?.canForce}><label class="gh-review-checkbox"><input type="checkbox" checked={force()} onChange={() => setForce(!force())} /><span>Submit while non-failing checks are pending</span></label></Show>
      <Show when={!eligibility()?.eligible && eligibility()?.message}><p class="gh-ready-error" role="alert">{eligibility()!.message}</p></Show>
      <Show when={props.error}><p class="gh-ready-error" role="alert">{props.error}</p></Show>
    </div>
  </ConfirmModal>;
}

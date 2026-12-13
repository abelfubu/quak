import { ConfirmModal, Textarea } from "@quak/ui";
import type { PullRequest } from "./types";

export const DEFAULT_APPROVAL_MESSAGE = ":thumbsup: LGTM";

interface ApprovalDialogProps {
  pr: PullRequest | null;
  message: string;
  busy: boolean;
  error: string;
  onMessage: (message: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ApprovalDialog(props: ApprovalDialogProps) {
  return (
    <ConfirmModal
      open={Boolean(props.pr)}
      title="Approve pull request"
      confirmLabel="Approve"
      busy={props.busy}
      showClose
      confirmKeys="Cmd+Enter"
      onClose={props.onCancel}
      onConfirm={props.onConfirm}
    >
      <div class="gh-approval">
        <p class="gh-approval-target">
          <strong>{props.pr?.repo}#{props.pr?.number}</strong>
          <span>{props.pr?.title}</span>
        </p>
        <Textarea
          label="Approval message"
          value={props.message}
          onInput={(event) => props.onMessage(event.currentTarget.value)}
          autofocus
          disabled={props.busy}
          rows={3}
          placeholder="Optional approval comment"
        />
        {props.error && <p class="gh-approval-error" role="alert">{props.error}</p>}
      </div>
    </ConfirmModal>
  );
}

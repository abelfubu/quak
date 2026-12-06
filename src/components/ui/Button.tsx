import { splitProps, type JSX } from "solid-js";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import { Spinner } from "./Spinner";
import "./Button.css";

export interface ButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "tonal" | "ghost" | "danger" | "icon";
  size?: "sm" | "md";
  icon?: IconName;
  /** Icon-only button needs an accessible name. */
  label?: string;
  /** Shows a spinner in place of the icon and disables the button. */
  loading?: boolean;
}

export function Button(props: ButtonProps) {
  const [local, rest] = splitProps(props, [
    "variant",
    "size",
    "icon",
    "label",
    "loading",
    "class",
    "children",
  ]);
  const iconOnly = () => local.variant === "icon" || (!local.children && local.icon);

  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || local.loading}
      class={cx(
        "btn",
        `btn-${local.variant ?? "tonal"}`,
        local.size === "sm" && "btn-sm",
        iconOnly() && "btn-icon",
        local.class,
      )}
      aria-label={iconOnly() ? (local.label ?? rest.title) : undefined}
      title={local.label ?? rest.title}
    >
      {local.loading ? (
        <Spinner size={local.size === "sm" ? 12 : 14} />
      ) : (
        local.icon && <Icon name={local.icon} size={local.size === "sm" ? 14 : 16} />
      )}
      {local.children}
    </button>
  );
}

import { Button, type ButtonProps } from "./Button";
import type { IconName } from "./Icon";

export interface IconButtonProps
  extends Omit<ButtonProps, "variant" | "icon" | "label" | "children"> {
  icon: IconName;
  /** Required accessible name; also used as the tooltip. */
  label: string;
}

/** Icon-only Button preset with a required accessible label. */
export function IconButton(props: IconButtonProps) {
  return <Button {...props} variant="icon" label={props.label} />;
}

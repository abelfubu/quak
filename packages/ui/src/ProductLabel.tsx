import "./ProductLabel.css";

export function ProductLabel(props: { children: string }) {
  return <span class="quak-product-label">{props.children}</span>;
}

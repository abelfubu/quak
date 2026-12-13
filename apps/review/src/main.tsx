import { render } from "solid-js/web";
import "@quak/ui/tokens.css";
import App from "./App";
import { RoutingReviewProvider } from "./providers/RoutingReviewProvider";
import { ReviewWorkspaceProvider } from "./stores/review";
import "./styles.css";

const provider = new RoutingReviewProvider();
render(() => (
  <ReviewWorkspaceProvider provider={provider}>
    <App />
  </ReviewWorkspaceProvider>
), document.getElementById("root")!);

import { render } from "solid-js/web";
import "@quak/ui/tokens.css";
import App from "./App";
import { GithubReviewProvider } from "./providers/GithubReviewProvider";
import { ReviewWorkspaceProvider } from "./stores/review";
import "./styles.css";

const provider = new GithubReviewProvider();
render(() => (
  <ReviewWorkspaceProvider provider={provider}>
    <App />
  </ReviewWorkspaceProvider>
), document.getElementById("root")!);

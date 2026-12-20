import { render } from "solid-js/web";
import { applyAppearance } from "@quak/theme";
import { App } from "./App";
import "./styles.css";

applyAppearance({ appearance: "system", theme: "github" });
render(() => <App />, document.getElementById("root")!);

// Full-width pages that open from the Desktop: Project (the picked project, an element from project.ts), Triggers (id "night": the triggers, trust stages and the night shift's morning report), Settings, Help, Rules (the autonomy map), Store (the connector store), Numbers (the factory's measures) and Deliver.
// Each page works on the project picked on the Workbench. app.ts puts the page in a window with a close button and,
// each time a page opens, asks the main process for the data that page shows (LOADS).
import { html, type TemplateResult } from "lit";
import { storeView, type StoreState } from "./store.ts";
import { numbersView } from "./numbers.ts";
import { deliverTab } from "./deliver.ts";
import { autonomy } from "./rules.ts";
import { triggersPage } from "./triggers.ts";
import { keyList, settingsBody } from "./settings.ts";
import { helpBody } from "./about.ts";
import { aboutLine } from "./update.ts";
import type { DeskEvent, State } from "./types.ts";

export const LOADS: Record<string, string[]> = {
  desktop: ["triggers.get"],
  settings: ["agents.get", "models.get", "choices.get"],
  numbers: ["metrics.get", "replay.list"],
  deliver: ["deliver.get"],
  store: ["connector.keys"],
  night: ["triggers.get", "morning.get"],
  settings: ["background.get"],
};

export interface PageContext {
  state: State;
  shop: StoreState;
  setShop: (next: StoreState) => void;
  send: (event: DeskEvent) => void;
}

export function pageBody(id: string, ctx: PageContext): TemplateResult | undefined {
  const { state, shop, setShop, send } = ctx;
  const current = state.projects.find((p) => p.name === state.project);
  if (id === "numbers") return numbersView(state.metrics, () => send({ type: "metrics.get" }), state.replay, send);
  if (id === "project") return html`<wizard-project></wizard-project>`;
  if (id === "night") return triggersPage(state.triggers, state.morning, send);
  if (id === "settings") return settingsBody(state, send);
  if (id === "help") return helpBody(keyList(), aboutLine(state.update));
  if (id === "rules") return autonomy(state.factory);
  if (id === "deliver") return deliverTab(state.deliver, send);
  if (id === "store") {
    const save = (connector: string, settings: Record<string, string>, keys: Record<string, string>) =>
      send({ type: "connector.save", data: { connector, settings, keys } });
    return storeView(
      state.factory,
      shop,
      setShop,
      current,
      (connector, on) => send({ type: "project.connector", data: { name: current?.name, connector, on } }),
      {
        saved: state.connectorKeys,
        save,
        tested: state.connectorTest,
        test: (connector) => send({ type: "connector.test", data: { connector } }),
        signin: (connector) => send({ type: "connector.signin", data: { connector } }),
      },
    );
  }
  return undefined;
}

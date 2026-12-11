// Full-width pages that open from the Desktop: the Store (the connector store) so far. Each page works on the
// project picked on the Workbench. app.ts puts the page in a window with a close button.
import { type TemplateResult } from "lit";
import { storeView, type StoreState } from "./store.ts";
import type { DeskEvent, State } from "./types.ts";

export interface PageContext {
  state: State;
  shop: StoreState;
  setShop: (next: StoreState) => void;
  send: (event: DeskEvent) => void;
}

export function pageBody(id: string, ctx: PageContext): TemplateResult | undefined {
  const { state, shop, setShop, send } = ctx;
  const current = state.projects.find((p) => p.name === state.project);
  if (id === "store") {
    return storeView(state.factory, shop, setShop, current, (connector, on) =>
      send({ type: "project.connector", data: { name: current?.name, connector, on } }));
  }
  return undefined;
}

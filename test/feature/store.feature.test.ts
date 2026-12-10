// Feature tests for the connector store: the real Wizard runs on a test repo with a draft and a reviewed connector. The tests click the
// Store tab, use the shelves and the search, and open a card to see its hosts, the draft warning and what each tool may do.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { openWizard, type Wizard } from "./wizard.ts";

const sap = `name: sap
description: SAP S/4HANA, read only
owner: "@lauPhilip"
environment: sandbox
status: reviewed
run: { command: node, args: [integrations/sap/src/server.js] }
hosts: [my.s4hana.example.com]
secrets: []
tools: { read: [sap_list_orders], write: [], irreversible: [], deny: [] }
`;
let wizard: Wizard;

const names = async () => (await wizard.page.locator(".store__name").allTextContents()).map((n) => n.trim()).sort();
const search = (text: string) => wizard.page.getByRole("searchbox", { name: "Search connectors" }).fill(text);
const shows = async (expected: string[]) => {
  for (let i = 0; i < 40 && JSON.stringify(await names()) !== JSON.stringify(expected); i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(await names(), expected);
};

before(async () => {
  wizard = await openWizard({ copy: ["integrations"], files: { "integrations/sap/connector.yaml": sap } });
});

after(async () => {
  await wizard?.close();
});

test("the Store tab shows every connector as a card with its tool counts", async () => {
  const { page } = wizard;
  await page.getByRole("tab", { name: "Store" }).click();
  await page.getByText("5 read · 6 write · 2 irreversible").waitFor();
  await shows(["economic", "sap"]);
});

test("the shelves and the search narrow the list", async () => {
  const { page } = wizard;
  const shelf = (name: string) => page.getByRole("button", { name, exact: true }).or(page.getByRole("tab", { name, exact: true })).first().click();
  await shelf("Draft");
  await shows(["economic"]);
  await shelf("Reviewed");
  await shows(["sap"]);
  await shelf("All");
  await search("invoices");
  await shows(["economic"]);
  await search("nothing like this");
  await page.getByText("No connectors match").waitFor();
  await search("");
});

test("opening a card shows its hosts, the draft warning and what each tool may do", async () => {
  const { page } = wizard;
  await page.locator(".store__head", { hasText: "economic" }).click();
  await page.getByText(/Calls: restapi\.e-conomic\.com/).waitFor();
  await page.getByText(/Draft: not reviewed yet/).waitFor();
  await page.getByRole("row", { name: /always asks/ }).filter({ hasText: "economic_book_draft_invoice" }).first().waitFor();
});

// Transcript text helpers for the Wizard UI state: the text of a tool call's content, and joining streamed message chunks into one message.
import type { ToolCallContent } from "@agentclientprotocol/sdk";
import type { Item } from "./types.ts";

export function contentText(content: ToolCallContent[] | null | undefined): string {
  return (content ?? [])
    .map((c) => (c.type === "content" && c.content.type === "text" ? c.content.text : c.type === "diff" ? `edited ${c.path}` : ""))
    .filter(Boolean)
    .join("\n");
}

export function say(items: Item[], role: "user" | "agent" | "thought", text: string): Item[] {
  const last = items.at(-1);
  if (last?.kind === "message" && last.role === role && role !== "user") return [...items.slice(0, -1), { ...last, text: last.text + text }];
  return [...items, { kind: "message", role, text }];
}

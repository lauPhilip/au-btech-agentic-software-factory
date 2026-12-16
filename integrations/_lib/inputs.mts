// Inputs for connector tools: the types a tool table may ask for, the check that runs before any call, the JSON Schema an agent sees,
// and the MCP text answer. Shared by read tools (server.mts) and write tools (write.mts).
export type Args = Record<string, unknown>;
export type Input = {
  type: "string" | "integer" | "number" | "list";
  description: string;
  required?: boolean;
  max?: number;
  items?: Record<string, Input>;
};

const KINDS: Record<Exclude<Input["type"], "list">, [(v: unknown) => boolean, string]> = {
  integer: [(v) => Number.isInteger(v) && (v as number) >= 0, "a whole number"],
  number: [(v) => typeof v === "number" && Number.isFinite(v), "a number"],
  string: [(v) => typeof v === "string", "a text"],
};

function checkList(key: string, input: Input, value: unknown): void {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`"${key}" must be a list with at least one item`);
  if (input.max && value.length > input.max) throw new Error(`"${key}" may have at most ${input.max} items`);
  for (const item of value) {
    if (!item || typeof item !== "object") throw new Error(`each item in "${key}" must be an object`);
    checkArgs(`${key} item`, input.items ?? {}, item as Args);
  }
}

function checkValue(key: string, input: Input, value: unknown): void {
  if (input.type === "list") return checkList(key, input, value);
  const [ok, what] = KINDS[input.type];
  if (!ok(value)) throw new Error(`"${key}" must be ${what}`);
  if (input.max && typeof value === "number" && value > input.max) throw new Error(`"${key}" may be at most ${input.max}`);
}

export function checkArgs(name: string, inputs: Record<string, Input>, args: Args): Args {
  for (const [key, input] of Object.entries(inputs)) {
    const value = args[key];
    if (value === undefined || value === "") {
      if (input.required) throw new Error(`${name} needs "${key}"`);
      continue;
    }
    checkValue(key, input, value);
  }
  return args;
}

function schemaOf(input: Input): object {
  if (input.type !== "list") return { type: input.type, description: input.description };
  return { type: "array", description: input.description, items: inputSchema(input.items ?? {}) };
}

export function inputSchema(inputs: Record<string, Input>) {
  return {
    type: "object" as const,
    properties: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, schemaOf(i)])),
    required: Object.entries(inputs)
      .filter(([, i]) => i.required)
      .map(([k]) => k),
  };
}

export const text = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value) }],
  isError,
});

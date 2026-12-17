// A fake `gh` for feature tests on Linux, macOS and Windows. It writes each call's arguments to gh.log and prints the answer of the first
// rule whose text is in the arguments, else "[]". On Linux and macOS it is a shell script. On Windows the Wizard runs `gh` without a shell,
// which finds only .exe files, so a tiny gh.exe is built with the C# compiler that ships with Windows (.NET Framework csc.exe).
// The fake's folder goes first on PATH until restore().
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export interface FakeGh {
  log(): string;
  restore(): void;
}

const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const cs = (s: string) => `@"${s.replace(/"/g, '""')}"`;

function shellScript(log: string, rules: [string, string][]): string {
  const cases = rules.map(([match, out]) => `  *${sh(match)}*) printf '%s\\n' ${sh(out)} ;;`);
  return ["#!/bin/sh", `printf '%s\\n' "$*" >> ${sh(log)}`, 'case "$*" in', ...cases, '  *) echo "[]" ;;', "esac", ""].join("\n");
}

function csharp(log: string, rules: [string, string][]): string {
  const checks = rules.map(([match, out]) => `    if (a.Contains(${cs(match)})) { Console.WriteLine(${cs(out)}); return 0; }`);
  return [
    "using System;",
    "using System.IO;",
    "class FakeGh {",
    "  static int Main() {",
    "    string c = Environment.CommandLine;",
    "    int i = c.StartsWith(\"\\\"\") ? c.IndexOf('\"', 1) + 1 : c.IndexOf(' ');",
    '    string a = i <= 0 || i >= c.Length ? "" : c.Substring(i).TrimStart();',
    `    File.AppendAllText(${cs(log)}, a + "\\n");`,
    ...checks,
    '    Console.WriteLine("[]");',
    "    return 0;",
    "  }",
    "}",
    "",
  ].join("\n");
}

function csc(): string {
  const root = process.env.WINDIR ?? "C:\\Windows";
  const found = ["Framework64", "Framework"].map((f) => join(root, "Microsoft.NET", f, "v4.0.30319", "csc.exe")).find(existsSync);
  if (!found) throw new Error("no C# compiler (csc.exe) from .NET Framework 4 on this PC");
  return found;
}

export function fakeGh(rules: [string, string][]): FakeGh {
  const dir = mkdtempSync(join(tmpdir(), "fake-gh-"));
  const bin = join(dir, "bin");
  const log = join(dir, "gh.log");
  mkdirSync(bin);
  writeFileSync(log, "");
  if (process.platform === "win32") {
    writeFileSync(join(dir, "gh.cs"), csharp(log, rules));
    execFileSync(csc(), ["/nologo", "/target:exe", `/out:${join(bin, "gh.exe")}`, join(dir, "gh.cs")], { windowsHide: true });
  } else {
    writeFileSync(join(bin, "gh"), shellScript(log, rules));
    chmodSync(join(bin, "gh"), 0o755);
  }
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path ?? ""}`;
  return {
    log: () => readFileSync(log, "utf8"),
    restore: () => {
      if (path !== undefined) process.env.PATH = path;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

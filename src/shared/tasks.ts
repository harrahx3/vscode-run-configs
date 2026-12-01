// Reads a tasks.json text: the shell and process tasks a sub-project can run by itself.
// Pure: no vscode import. Other task types (npm, gulp, …) are left out.
import { parse } from "jsonc-parser";

export interface ProjectTask {
  label: string;
  kind: "shell" | "process";
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
  isBackground: boolean;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** An argument is a string, or an object { value, quoting } that VS Code accepts too. */
function argValue(a: unknown): string | undefined {
  if (typeof a === "string") return a;
  if (isRecord(a) && typeof a.value === "string") return a.value;
  return undefined;
}

export function parseTasks(text: string): ProjectTask[] {
  const parsed: unknown = parse(text);
  const raw = isRecord(parsed) ? parsed.tasks : undefined;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((t: unknown): ProjectTask[] => {
    if (!isRecord(t) || typeof t.label !== "string" || typeof t.command !== "string") return [];
    const kind = t.type === "shell" ? "shell" : t.type === "process" ? "process" : undefined;
    if (!kind) return [];
    const options = isRecord(t.options) ? t.options : {};
    const env = isRecord(options.env)
      ? Object.fromEntries(
          Object.entries(options.env).filter(([, v]) => typeof v === "string") as [
            string,
            string,
          ][],
        )
      : undefined;
    return [
      {
        label: t.label,
        kind,
        command: t.command,
        args: (Array.isArray(t.args) ? t.args : [])
          .map(argValue)
          .filter((a): a is string => a !== undefined),
        cwd: typeof options.cwd === "string" ? options.cwd : undefined,
        env,
        isBackground: t.isBackground === true,
      },
    ];
  });
}

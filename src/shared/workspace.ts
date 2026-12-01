// Path helpers for projects that sit below a workspace folder. Pure: no vscode import.

/** `path` relative to `base` ("" when they are the same folder; `path` itself when outside). */
export function relativeTo(base: string, path: string): string {
  const b = base.replace(/\/+$/, "");
  if (path === b) return "";
  return path.startsWith(`${b}/`) ? path.slice(b.length + 1) : path;
}

/**
 * VS Code only knows the variables of a workspace folder, so a sub-project's entry is started
 * with its own folder in place of `${workspaceFolder}`.
 */
export function bindWorkspaceFolder<T>(value: T, root: string): T {
  if (typeof value === "string") return value.split("${workspaceFolder}").join(root) as T;
  if (Array.isArray(value)) return value.map((v) => bindWorkspaceFolder(v, root)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, bindWorkspaceFolder(v, root)]),
    ) as T;
  return value;
}

/**
 * The name a debug session carries. A sub-project's name is prefixed, so the "Run" of two
 * projects are told apart; the root project keeps the plain name.
 */
export function debugName(name: string, projectName?: string): string {
  return projectName ? `${projectName} · ${name}` : name;
}

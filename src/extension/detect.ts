// Scans a project folder (bounded: excluded build/venv folders, capped file count and size)
// and hands the result to the pure detectCore.
import * as vscode from "vscode";
import { relativeTo } from "../shared/workspace";
import { ENV_TEMPLATE } from "./envNames";
import { hintsOf, suggest, type Hints, type Scan, type Suggestion } from "./detectCore";
import type { Project } from "./projects";

const EXCLUDE =
  "**/{node_modules,.venv,venv,.git,dist,build,out,__pycache__,.tox,.mypy_cache,.pytest_cache,.ruff_cache,site-packages,.vscode-test,archive}/**";
const MAX_PY_FILES = 3000;
const MAX_BYTES = 256 * 1024;
const CACHE_MS = 20_000;

export interface Detection {
  suggestions: Suggestion[];
  hints: Hints;
}

const cache = new Map<string, { at: number; result: Promise<Detection> }>();

async function readText(uri: vscode.Uri): Promise<string | undefined> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.size > MAX_BYTES) return undefined;
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return undefined;
  }
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

async function scanProject(project: Project): Promise<Scan> {
  // Paths are relative to the project folder, whatever workspace it sits in.
  const relIn = (uri: vscode.Uri) => relativeTo(project.uri.path, uri.path);
  const pattern = (glob: string) => new vscode.RelativePattern(project.uri, glob);
  const [pyFiles, projectFiles] = await Promise.all([
    vscode.workspace.findFiles(pattern("**/*.py"), EXCLUDE, MAX_PY_FILES),
    vscode.workspace.findFiles(
      pattern(
        "**/{pyproject.toml,package.json,pnpm-lock.yaml,yarn.lock,bun.lockb,bun.lock,package-lock.json,vite.config.*,.env.template,.env.example,.env.sample,.env_template,env.example}",
      ),
      EXCLUDE,
      500,
    ),
  ]);
  const texts = new Map<string, string>();
  const known = new Set<string>();
  const wanted = (p: string) =>
    /(pyproject\.toml|package\.json|vite\.config\.\w+|\.py)$/.test(p) || ENV_TEMPLATE.test(p);
  const all = [...pyFiles, ...projectFiles];
  for (let i = 0; i < all.length; i += 64) {
    await Promise.all(
      all.slice(i, i + 64).map(async (uri) => {
        const p = relIn(uri);
        known.add(p);
        if (!wanted(p)) return;
        const text = await readText(uri);
        if (text !== undefined) texts.set(p, text);
      }),
    );
  }
  // Interpreters, test folders and env files of every Python project root (only checked
  // for existence; env files are never read).
  const roots = new Set([""]);
  for (const p of known)
    if (p.endsWith("pyproject.toml")) roots.add(p.split("/").slice(0, -1).join("/"));
  const probes = [
    ".venv/bin/python",
    "venv/bin/python",
    ".venv/Scripts/python.exe",
    "tests",
    ".env",
  ];
  await Promise.all(
    [...roots].flatMap((root) =>
      probes.map(async (probe) => {
        const p = root ? `${root}/${probe}` : probe;
        if (await exists(vscode.Uri.joinPath(project.uri, p))) known.add(p);
      }),
    ),
  );
  return { texts, exists: known };
}

/** Suggestions and form hints for a project; cached briefly so the form opens fast. */
export function detect(project: Project, fresh = false): Promise<Detection> {
  const key = project.uri.toString();
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const result = scanProject(project).then((scan) => {
    const suggestions = suggest(scan);
    return { suggestions, hints: hintsOf(scan, suggestions) };
  });
  cache.set(key, { at: Date.now(), result });
  result.catch(() => cache.delete(key));
  return result;
}

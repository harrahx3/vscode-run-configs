// The projects of the open workspace: each workspace folder, and the sub-folders below it that
// look like projects, so a folder holding several projects shows each one on its own.
import * as vscode from "vscode";
import { relativeTo } from "../shared/workspace";

export interface Project {
  /** Name shown in the side panel and in pickers. */
  name: string;
  /** Folder of the project; its .vscode/launch.json holds its configurations. */
  uri: vscode.Uri;
  /** Workspace folder the project belongs to; the root project is the workspace folder itself. */
  workspace: vscode.WorkspaceFolder;
}

/** Files that make a folder a project. */
const MARKERS = [".vscode/launch.json", "pyproject.toml", "package.json", "requirements.txt"];
/** Folders never looked at for sub-projects. */
const SKIP = new Set([
  "node_modules",
  "venv",
  "dist",
  "build",
  "out",
  "__pycache__",
  "site-packages",
  "archive",
]);

function nameOf(uri: vscode.Uri): string {
  return uri.path.split("/").pop() ?? uri.path;
}

export function rootProject(workspace: vscode.WorkspaceFolder): Project {
  return { name: workspace.name, uri: workspace.uri, workspace };
}

export function isRoot(project: Project): boolean {
  return project.uri.toString() === project.workspace.uri.toString();
}

/** Where a sub-project sits ("" for a workspace folder); the folder name is added in a multi-root workspace. */
export function where(project: Project): string {
  if (isRoot(project)) return "";
  const inside = relativeTo(project.workspace.uri.path, project.uri.path);
  return (vscode.workspace.workspaceFolders?.length ?? 0) > 1
    ? `${project.workspace.name}/${inside}`
    : inside;
}

/** The project a folder belongs to, when it is inside a workspace folder. */
export function projectAt(uri: vscode.Uri): Project | undefined {
  const workspace = vscode.workspace.getWorkspaceFolder(uri);
  if (!workspace) return undefined;
  if (uri.toString() === workspace.uri.toString()) return rootProject(workspace);
  return { name: nameOf(uri), uri, workspace };
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

async function isProject(folder: vscode.Uri): Promise<boolean> {
  const hits = await Promise.all(MARKERS.map((m) => exists(vscode.Uri.joinPath(folder, m))));
  return hits.some(Boolean);
}

/** The folders directly below `folder`, minus hidden folders and build output, by name. */
async function subfolders(folder: vscode.Uri): Promise<vscode.Uri[]> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(folder);
    return entries
      .filter(
        ([name, type]) =>
          type === vscode.FileType.Directory && !name.startsWith(".") && !SKIP.has(name),
      )
      .map(([name]) => name)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => vscode.Uri.joinPath(folder, name));
  } catch {
    return [];
  }
}

/**
 * Each workspace folder, followed by its sub-folders that are projects. The workspace folder is
 * listed itself when it is a project, or when it holds no sub-project (an empty folder still
 * shows up, as it always did).
 */
export async function discoverProjects(): Promise<Project[]> {
  const groups = await Promise.all(
    (vscode.workspace.workspaceFolders ?? []).map(async (workspace) => {
      const subs = await subfolders(workspace.uri);
      const flags = await Promise.all(subs.map(isProject));
      const found: Project[] = subs
        .filter((_, i) => flags[i])
        .map((uri) => ({ name: nameOf(uri), uri, workspace }));
      const rootIsProject = await isProject(workspace.uri);
      return rootIsProject || found.length === 0 ? [rootProject(workspace), ...found] : found;
    }),
  );
  return groups.flat();
}

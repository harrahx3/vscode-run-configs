// Reads and writes the .vscode/launch.json of each project.
import * as vscode from "vscode";
import { fromLaunch, type FormModel, type LaunchEntry, type Section } from "../shared/model";
import {
  offsetOf,
  parseLaunch,
  removeEntry,
  renameInCompounds,
  upsertEntry,
  type ParsedLaunch,
} from "./launchText";
import type { Project } from "./projects";

export interface ConfigRef {
  project: Project;
  section: Section;
  name: string;
}

export interface StoredConfig extends ConfigRef {
  entry: LaunchEntry;
  model: FormModel;
}

export function launchUri(project: Project): vscode.Uri {
  return vscode.Uri.joinPath(project.uri, ".vscode", "launch.json");
}

/** The text as VS Code sees it: an open (possibly unsaved) editor wins over the disk. */
export async function readLaunchText(project: Project): Promise<string> {
  const uri = launchUri(project);
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) return open.getText();
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return "";
  }
}

export async function readProject(
  project: Project,
): Promise<ParsedLaunch & { items: StoredConfig[] }> {
  const parsed = parseLaunch(await readLaunchText(project));
  const items: StoredConfig[] = [];
  for (const section of ["configurations", "compounds"] as Section[])
    for (const entry of parsed[section]) {
      if (typeof entry.name !== "string") continue;
      items.push({ project, section, name: entry.name, entry, model: fromLaunch(entry, section) });
    }
  return { ...parsed, items };
}

export async function findConfig(ref: ConfigRef): Promise<StoredConfig | undefined> {
  return (await readProject(ref.project)).items.find(
    (i) => i.section === ref.section && i.name === ref.name,
  );
}

/** Applies a text transformation to launch.json through the editor model, then saves it. */
export async function updateLaunch(
  project: Project,
  change: (text: string) => string,
): Promise<void> {
  const uri = launchUri(project);
  const before = await readLaunchText(project);
  const after = change(before);
  if (after === before) return;
  let doc: vscode.TextDocument | undefined;
  try {
    doc = await vscode.workspace.openTextDocument(uri);
  } catch {
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(project.uri, ".vscode"));
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(after));
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    uri,
    new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)),
    after,
  );
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error("Could not edit launch.json.");
  await doc.save();
}

export async function saveEntry(
  project: Project,
  section: Section,
  entry: LaunchEntry,
  previous?: { name: string; section: Section },
): Promise<void> {
  await updateLaunch(project, (text) => {
    let out = upsertEntry(text, section, entry, previous?.name, previous?.section);
    const name = entry.name as string;
    if (previous && previous.section === "configurations" && previous.name !== name)
      out = renameInCompounds(out, previous.name, name);
    return out;
  });
}

export async function deleteEntry(ref: ConfigRef): Promise<void> {
  await updateLaunch(ref.project, (text) => {
    const out = removeEntry(text, ref.section, ref.name);
    return ref.section === "configurations" ? renameInCompounds(out, ref.name) : out;
  });
}

export async function revealEntry(ref: ConfigRef): Promise<void> {
  const doc = await vscode.workspace.openTextDocument(launchUri(ref.project));
  const offset = offsetOf(doc.getText(), ref.section, ref.name) ?? 0;
  const pos = doc.positionAt(offset);
  await vscode.window.showTextDocument(doc, { selection: new vscode.Range(pos, pos) });
}

export async function openLaunchJson(project: Project): Promise<void> {
  const uri = launchUri(project);
  if (!(await readLaunchText(project)).trim())
    await updateLaunch(project, () => '{\n  "version": "0.2.0",\n  "configurations": []\n}\n');
  await vscode.window.showTextDocument(uri);
}

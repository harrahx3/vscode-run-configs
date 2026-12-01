// The side panel: the projects of the workspace (when there are several) -> their configurations.
import * as vscode from "vscode";
import { KINDS, summary } from "../shared/model";
import type { Runner } from "./runner";
import { discoverProjects, where, type Project } from "./projects";
import { launchUri, readProject, type StoredConfig } from "./store";

export type Node =
  | { type: "project"; project: Project }
  | { type: "config"; config: StoredConfig }
  | { type: "error"; project: Project; message: string };

const KIND_ICON = Object.fromEntries(KINDS.map((k) => [k.kind, k.icon]));

export class ConfigTree implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [this.changed];

  constructor(private readonly runner: Runner) {
    const watcher = vscode.workspace.createFileSystemWatcher("**/.vscode/launch.json");
    this.disposables.push(
      watcher,
      watcher.onDidChange(() => this.refresh()),
      watcher.onDidCreate(() => this.refresh()),
      watcher.onDidDelete(() => this.refresh()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.refresh()),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.path.endsWith("/.vscode/launch.json")) this.refresh();
      }),
      runner.onDidChange(() => this.refresh()),
    );
  }

  refresh(): void {
    this.changed.fire(undefined);
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (!node) {
      const projects = await discoverProjects();
      if (projects.length === 1) return this.configsOf(projects[0]);
      return projects.map((project) => ({ type: "project", project }));
    }
    return node.type === "project" ? this.configsOf(node.project) : [];
  }

  private async configsOf(project: Project): Promise<Node[]> {
    const read = await readProject(project);
    const nodes: Node[] = read.items.map((config) => ({ type: "config", config }));
    if (read.error) nodes.unshift({ type: "error", project, message: read.error });
    return nodes;
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.type === "project") {
      const item = new vscode.TreeItem(node.project.name, vscode.TreeItemCollapsibleState.Expanded);
      item.iconPath = vscode.ThemeIcon.Folder;
      item.contextValue = "folder";
      item.description = where(node.project) || undefined;
      item.resourceUri = node.project.uri;
      return item;
    }
    if (node.type === "error") {
      const item = new vscode.TreeItem(node.message);
      item.iconPath = new vscode.ThemeIcon("warning");
      item.description = "click to open it";
      item.command = {
        command: "vscode.open",
        title: "Open",
        arguments: [launchUri(node.project)],
      };
      return item;
    }
    const { config } = node;
    const running = this.runner.sessionsOf(config, config.model.members);
    const item = new vscode.TreeItem(config.name);
    item.description = running.length
      ? `● running · ${summary(config.model)}`
      : summary(config.model);
    item.iconPath = running.length
      ? new vscode.ThemeIcon("debug-alt", new vscode.ThemeColor("debugIcon.startForeground"))
      : new vscode.ThemeIcon(KIND_ICON[config.model.kind] ?? "gear");
    item.contextValue = running.length ? "config.running" : "config.idle";
    item.tooltip = new vscode.MarkdownString(
      `**${config.name}**\n\n${KINDS.find((k) => k.kind === config.model.kind)?.label}` +
        `\n\n\`\`\`json\n${JSON.stringify(config.entry, null, 2)}\n\`\`\`\n\nClick to edit.`,
    );
    item.command = { command: "runConfigs.edit", title: "Edit", arguments: [node] };
    return item;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

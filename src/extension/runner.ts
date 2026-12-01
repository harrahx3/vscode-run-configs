// Starts / stops configurations and tracks which ones are running.
import * as vscode from "vscode";
import { bindWorkspaceFolder, debugName } from "../shared/workspace";
import { isRoot, projectAt, type Project } from "./projects";
import { runProjectTask } from "./projectTasks";
import { readProject, type ConfigRef } from "./store";

const LAST_RUN = "runConfigs.lastRun";

interface LastRun {
  /** URI of the project folder (kept under this key so existing state still reads). */
  folder: string;
  name: string;
  noDebug: boolean;
}

export class Runner implements vscode.Disposable {
  private readonly sessions = new Set<vscode.DebugSession>();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [this.changed];
  /** Debug names of the members of sub-project compounds that stop together. */
  private readonly stopGroups: string[][] = [];

  constructor(private readonly state: vscode.Memento) {
    for (const s of vscode.debug.activeDebugSession ? [vscode.debug.activeDebugSession] : [])
      if (!s.parentSession) this.sessions.add(s);
    this.disposables.push(
      vscode.debug.onDidStartDebugSession((s) => {
        if (s.parentSession) return; // child processes of a run show under their parent
        this.sessions.add(s);
        this.changed.fire();
      }),
      vscode.debug.onDidTerminateDebugSession((s) => {
        if (this.sessions.delete(s)) this.changed.fire();
        this.stopGroupOf(s);
      }),
    );
  }

  private sameWorkspace(s: vscode.DebugSession, project: Project): boolean {
    return (
      !s.workspaceFolder || s.workspaceFolder.uri.toString() === project.workspace.uri.toString()
    );
  }

  /** Top-level sessions of a configuration (for a compound: of any of its members). */
  sessionsOf(ref: ConfigRef, members: readonly string[] = []): vscode.DebugSession[] {
    const names = (ref.section === "compounds" ? members : [ref.name]).map((n) =>
      debugName(n, isRoot(ref.project) ? undefined : ref.project.name),
    );
    return [...this.sessions].filter(
      (s) => names.includes(s.configuration.name) && this.sameWorkspace(s, ref.project),
    );
  }

  async start(ref: ConfigRef, noDebug: boolean): Promise<boolean> {
    await this.state.update(LAST_RUN, {
      folder: ref.project.uri.toString(),
      name: ref.name,
      noDebug,
    } satisfies LastRun);
    this.changed.fire();
    if (isRoot(ref.project))
      // By name: VS Code resolves it from launch.json, compounds included.
      return vscode.debug.startDebugging(ref.project.workspace, ref.name, { noDebug });
    return this.startInProject(ref, noDebug);
  }

  /**
   * VS Code reads the launch.json of workspace folders only, so an entry of a sub-project is
   * started as an object, with its own folder in place of ${workspaceFolder}. A compound starts
   * its members one after the other.
   */
  private async startInProject(ref: ConfigRef, noDebug: boolean): Promise<boolean> {
    const items = (await readProject(ref.project)).items;
    const find = (section: ConfigRef["section"], name: string) =>
      items.find((i) => i.section === section && i.name === name);
    const members =
      ref.section === "compounds" ? (find("compounds", ref.name)?.model.members ?? []) : [ref.name];
    // The compound's own preLaunchTask runs first, then each member's, as VS Code does.
    const compoundTask = find("compounds", ref.name)?.model.preLaunchTask.trim();
    if (ref.section === "compounds" && compoundTask) {
      if (!(await runProjectTask(ref.project, compoundTask))) return false;
    }
    const results: boolean[] = [];
    const started: string[] = [];
    for (const name of members) {
      const config = find("configurations", name);
      if (!config) continue;
      const task = config.model.preLaunchTask.trim();
      if (task && !(await runProjectTask(ref.project, task))) return false;
      const entry = bindWorkspaceFolder(config.entry, ref.project.uri.fsPath);
      const debugConfig = {
        ...entry,
        name: debugName(name, ref.project.name),
      } as vscode.DebugConfiguration;
      // VS Code would look the task up in the workspace folder's tasks.json, where it is not.
      delete debugConfig.preLaunchTask;
      const ok = await vscode.debug.startDebugging(ref.project.workspace, debugConfig, { noDebug });
      results.push(ok);
      started.push(debugConfig.name);
    }
    // VS Code applies "stop them all" only to the compounds of workspace folders; here it is ours.
    if (
      ref.section === "compounds" &&
      find("compounds", ref.name)?.model.stopAll &&
      started.length > 1
    )
      this.stopGroups.push(started);
    return results.length > 0 && results.every(Boolean);
  }

  /** When a member of a stop-together group ends, the other members of its group are stopped. */
  private stopGroupOf(ended: vscode.DebugSession): void {
    const i = this.stopGroups.findIndex((g) => g.includes(ended.configuration.name));
    if (i < 0) return;
    const [group] = this.stopGroups.splice(i, 1);
    for (const s of this.sessions)
      if (s !== ended && group.includes(s.configuration.name)) void vscode.debug.stopDebugging(s);
  }

  async stop(ref: ConfigRef, members: readonly string[] = []): Promise<void> {
    await Promise.all(this.sessionsOf(ref, members).map((s) => vscode.debug.stopDebugging(s)));
  }

  async restart(ref: ConfigRef, members: readonly string[] = []): Promise<void> {
    const running = this.sessionsOf(ref, members);
    const noDebug = running.some((s) => s.configuration.noDebug === true);
    await this.stop(ref, members);
    await this.start(ref, noDebug);
  }

  lastRun(): (ConfigRef & { noDebug: boolean }) | undefined {
    const last = this.state.get<LastRun>(LAST_RUN);
    const project = last?.folder ? projectAt(vscode.Uri.parse(last.folder)) : undefined;
    if (!last || !project) return undefined;
    return { project, section: "configurations", name: last.name, noDebug: last.noDebug };
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

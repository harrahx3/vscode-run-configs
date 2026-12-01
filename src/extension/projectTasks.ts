// Tasks of a sub-project's .vscode/tasks.json. VS Code only knows the tasks of workspace folders,
// so a sub-project's preLaunchTask is read and run here, before its configuration starts.
import * as vscode from "vscode";
import { parseTasks, type ProjectTask } from "../shared/tasks";
import { bindWorkspaceFolder } from "../shared/workspace";
import type { Project } from "./projects";

async function readTasks(project: Project): Promise<ProjectTask[]> {
  try {
    const uri = vscode.Uri.joinPath(project.uri, ".vscode", "tasks.json");
    return parseTasks(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
  } catch {
    return [];
  }
}

/** Labels of the tasks a sub-project offers, for the form's task list. */
export async function projectTaskLabels(project: Project): Promise<string[]> {
  return [...new Set((await readTasks(project)).map((t) => t.label))].sort();
}

/**
 * Runs a task of the sub-project's tasks.json and waits for it to end. Resolves to whether it
 * exited with code 0. A background task keeps running, so it counts as started.
 */
export async function runProjectTask(project: Project, label: string): Promise<boolean> {
  const found = (await readTasks(project)).find((t) => t.label === label);
  if (!found) {
    void vscode.window.showErrorMessage(
      `The task "${label}" is not in the .vscode/tasks.json of ${project.name}.`,
    );
    return false;
  }
  const root = project.uri.fsPath;
  const options = {
    cwd: found.cwd ? bindWorkspaceFolder(found.cwd, root) : root,
    env: found.env,
  };
  const args = found.args.map((a) => bindWorkspaceFolder(a, root));
  const command = bindWorkspaceFolder(found.command, root);
  const execution =
    found.kind === "process"
      ? new vscode.ProcessExecution(command, args, options)
      : new vscode.ShellExecution(command, args, options);
  // A unique id tells this run's end event apart from any other task's.
  const id = `${Date.now()}-${Math.random()}`;
  const task = new vscode.Task(
    { type: "runConfigs.project", id, label },
    project.workspace,
    label,
    "Run Configurations",
    execution,
  );
  if (found.isBackground) {
    await vscode.tasks.executeTask(task);
    return true;
  }
  const exit = new Promise<number | undefined>((resolve) => {
    const sub = vscode.tasks.onDidEndTaskProcess((e) => {
      if (e.execution.task.definition.id !== id) return;
      sub.dispose();
      resolve(e.exitCode);
    });
  });
  await vscode.tasks.executeTask(task);
  const code = await exit;
  if (code !== 0)
    void vscode.window.showWarningMessage(
      `The task "${label}" did not succeed, so its configuration was not started.`,
    );
  return code === 0;
}

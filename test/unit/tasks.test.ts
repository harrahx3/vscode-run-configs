import { describe, expect, it } from "vitest";
import { parseTasks } from "../../src/shared/tasks";

describe("parseTasks", () => {
  it("reads shell and process tasks, with comments and trailing commas", () => {
    const text = `{
      // Build the front end.
      "version": "2.0.0",
      "tasks": [
        {
          "label": "Build",
          "type": "shell",
          "command": "npm",
          "args": ["run", { "value": "build", "quoting": "strong" }],
          "options": { "cwd": "\${workspaceFolder}", "env": { "NODE_ENV": "dev", "N": 1 } },
          "isBackground": false,
        },
        { "label": "Lint", "type": "process", "command": "eslint", "args": [] },
      ],
    }`;
    expect(parseTasks(text)).toEqual([
      {
        label: "Build",
        kind: "shell",
        command: "npm",
        args: ["run", "build"],
        cwd: "${workspaceFolder}",
        env: { NODE_ENV: "dev" },
        isBackground: false,
      },
      { label: "Lint", kind: "process", command: "eslint", args: [], isBackground: false },
    ]);
  });

  it("leaves out tasks of other types and tasks without a label or command", () => {
    const text = JSON.stringify({
      tasks: [
        { label: "npm test", type: "npm", script: "test" },
        { type: "shell", command: "make" },
        { label: "No command", type: "shell" },
        { label: "Make", type: "shell", command: "make" },
      ],
    });
    expect(parseTasks(text).map((t) => t.label)).toEqual(["Make"]);
  });

  it("returns nothing for a file that is not a tasks.json", () => {
    expect(parseTasks("")).toEqual([]);
    expect(parseTasks('{"tasks": "nope"}')).toEqual([]);
  });
});

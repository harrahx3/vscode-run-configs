import { describe, expect, it } from "vitest";
import { bindWorkspaceFolder, debugName, relativeTo } from "../../src/shared/workspace";

describe("relativeTo", () => {
  it("gives the path below the base folder", () => {
    expect(relativeTo("/work/ws", "/work/ws/api/src")).toBe("api/src");
  });

  it("is empty for the base folder itself and tolerates a trailing slash", () => {
    expect(relativeTo("/work/ws", "/work/ws")).toBe("");
    expect(relativeTo("/work/ws/", "/work/ws")).toBe("");
  });

  it("does not match a sibling that shares the prefix", () => {
    expect(relativeTo("/work/ws", "/work/ws2/api")).toBe("/work/ws2/api");
  });
});

describe("bindWorkspaceFolder", () => {
  it("replaces ${workspaceFolder} everywhere in an entry, nested values included", () => {
    const entry = {
      name: "Run",
      cwd: "${workspaceFolder}/src",
      program: "${workspaceFolder}/main.py",
      env: { DATA: "${workspaceFolder}/data" },
      args: ["--root", "${workspaceFolder}"],
      port: 8000,
      justified: true,
    };
    expect(bindWorkspaceFolder(entry, "/work/ws/api")).toEqual({
      name: "Run",
      cwd: "/work/ws/api/src",
      program: "/work/ws/api/main.py",
      env: { DATA: "/work/ws/api/data" },
      args: ["--root", "/work/ws/api"],
      port: 8000,
      justified: true,
    });
  });

  it("leaves other variables alone", () => {
    expect(bindWorkspaceFolder("${workspaceFolderBasename}/x", "/a")).toBe(
      "${workspaceFolderBasename}/x",
    );
  });
});

describe("debugName", () => {
  it("keeps the plain name for the root project", () => {
    expect(debugName("Run API")).toBe("Run API");
  });

  it("prefixes the project name so two projects' configurations are told apart", () => {
    expect(debugName("Run", "api")).toBe("api · Run");
  });
});

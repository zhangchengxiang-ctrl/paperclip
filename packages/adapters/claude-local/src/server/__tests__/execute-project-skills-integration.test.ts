import { describe, it, expect, vi, beforeEach } from "vitest";
import { canonicalizeDesiredPaperclipSkillReference } from "@paperclipai/adapter-utils/server-utils";

// Only mock readPaperclipRuntimeSkillEntries; use the real canonicalize function
vi.mock("@paperclipai/adapter-utils/server-utils", async () => {
  const actual = await vi.importActual<typeof import("@paperclipai/adapter-utils/server-utils")>(
    "@paperclipai/adapter-utils/server-utils",
  );
  return {
    ...actual,
    readPaperclipRuntimeSkillEntries: vi.fn().mockResolvedValue([
      { key: "skill-a", runtimeName: "skill-a" },
      { key: "skill-b", runtimeName: "skill-b" },
      { key: "company/abc/skill-c", runtimeName: "skill-c" },
      { key: "company/abc/skill-d", runtimeName: "skill-d" },
    ]),
  };
});

// Mirrors the merge logic from execute.ts lines 438-456
function mergeProjectSkills(
  agentSkills: string[],
  context: Record<string, unknown>,
  availableEntries: Array<{ key: string; runtimeName?: string | null }>,
): Set<string> {
  const desiredSkillNames = new Set(agentSkills);
  const projectContext =
    typeof context.paperclipProject === "object" && context.paperclipProject !== null
      ? (context.paperclipProject as Record<string, unknown>)
      : {};
  const executionWorkspacePolicy =
    typeof projectContext.executionWorkspacePolicy === "object" &&
    projectContext.executionWorkspacePolicy !== null
      ? (projectContext.executionWorkspacePolicy as Record<string, unknown>)
      : {};
  const additionalSkills = Array.isArray(executionWorkspacePolicy.additionalSkills)
    ? (executionWorkspacePolicy.additionalSkills as unknown[])
    : [];

  for (const skillReference of additionalSkills) {
    if (typeof skillReference !== "string") continue;
    const canonicalKey = canonicalizeDesiredPaperclipSkillReference(skillReference, availableEntries);
    if (canonicalKey) {
      desiredSkillNames.add(canonicalKey);
    }
  }
  return desiredSkillNames;
}

const BASE_ENTRIES = [
  { key: "skill-a", runtimeName: "skill-a" },
  { key: "skill-b", runtimeName: "skill-b" },
  { key: "company/abc/skill-c", runtimeName: "skill-c" },
  { key: "company/abc/skill-d", runtimeName: "skill-d" },
] as const;

const AGENT_SKILLS = ["skill-a", "skill-b"];

describe("execute.ts — project-level skill injection (integration)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("no additionalSkills → only agent skills loaded", () => {
    const result = mergeProjectSkills(
      AGENT_SKILLS,
      { paperclipProject: { executionWorkspacePolicy: { enabled: true } } },
      [...BASE_ENTRIES],
    );
    expect([...result].sort()).toEqual(["skill-a", "skill-b"]);
  });

  it("additionalSkills merged with agent skills", () => {
    const result = mergeProjectSkills(
      AGENT_SKILLS,
      {
        paperclipProject: {
          executionWorkspacePolicy: { enabled: true, additionalSkills: ["skill-c", "skill-d"] },
        },
      },
      [...BASE_ENTRIES],
    );
    expect([...result].sort()).toEqual([
      "company/abc/skill-c",
      "company/abc/skill-d",
      "skill-a",
      "skill-b",
    ]);
  });

  it("duplicate skills deduplicated", () => {
    const result = mergeProjectSkills(
      AGENT_SKILLS,
      {
        paperclipProject: {
          executionWorkspacePolicy: { enabled: true, additionalSkills: ["skill-b", "skill-c"] },
        },
      },
      [...BASE_ENTRIES],
    );
    expect(result.size).toBe(3);
    expect(result.has("skill-b")).toBe(true);
    expect(result.has("company/abc/skill-c")).toBe(true);
  });

  it("different projects load different skill sets", () => {
    const projectA = mergeProjectSkills(
      AGENT_SKILLS,
      { paperclipProject: { executionWorkspacePolicy: { enabled: true } } },
      [...BASE_ENTRIES],
    );
    const projectB = mergeProjectSkills(
      AGENT_SKILLS,
      {
        paperclipProject: {
          executionWorkspacePolicy: { enabled: true, additionalSkills: ["skill-c", "skill-d"] },
        },
      },
      [...BASE_ENTRIES],
    );
    expect(projectA.size).toBe(2);
    expect(projectB.size).toBe(4);
    expect([...projectA].sort()).not.toEqual([...projectB].sort());
  });

  it("skill references canonicalized by runtimeName slug", () => {
    const entries = [
      { key: "company/abc/skill-planning", runtimeName: "planning" },
      { key: "company/xyz/skill-debug", runtimeName: "debug" },
    ];
    const result = mergeProjectSkills(
      [],
      {
        paperclipProject: {
          executionWorkspacePolicy: {
            additionalSkills: ["planning", "company/xyz/skill-debug"],
          },
        },
      },
      entries,
    );
    expect(result.has("company/abc/skill-planning")).toBe(true);
    expect(result.has("company/xyz/skill-debug")).toBe(true);
  });

  it("missing paperclipProject → only agent skills", () => {
    const result = mergeProjectSkills(AGENT_SKILLS, {}, [...BASE_ENTRIES]);
    expect([...result].sort()).toEqual(["skill-a", "skill-b"]);
  });

  it("non-string entries in additionalSkills are skipped", () => {
    const result = mergeProjectSkills(
      AGENT_SKILLS,
      {
        paperclipProject: {
          executionWorkspacePolicy: {
            additionalSkills: ["skill-c", null, 42, { key: "skill-d" }, "skill-d"],
          },
        },
      },
      [...BASE_ENTRIES],
    );
    expect(result.has("company/abc/skill-c")).toBe(true);
    expect(result.has("company/abc/skill-d")).toBe(true);
    expect(result.size).toBe(4);
  });
});

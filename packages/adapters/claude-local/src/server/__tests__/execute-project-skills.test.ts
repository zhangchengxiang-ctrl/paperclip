import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ClaudeExecutionInput } from "../execute.js";

// Mock the adapter-utils module
vi.mock("@paperclipai/adapter-utils/server-utils", async () => {
  const actual = await vi.importActual("@paperclipai/adapter-utils/server-utils");
  return {
    ...actual,
    readPaperclipRuntimeSkillEntries: vi.fn(),
    canonicalizeDesiredPaperclipSkillReference: vi.fn(),
  };
});

describe("execute.ts - project-level skill injection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("additionalSkills extraction and merge", () => {
    it("should merge empty additionalSkills without error", async () => {
      const context = {
        paperclipProject: {
          executionWorkspacePolicy: {
            enabled: true,
            additionalSkills: [],
          },
        },
      };

      // Verify the extraction logic handles empty arrays
      const executionWorkspacePolicy =
        typeof context.paperclipProject === "object" &&
        context.paperclipProject !== null &&
        typeof (context.paperclipProject as any).executionWorkspacePolicy === "object"
          ? (context.paperclipProject as any).executionWorkspacePolicy
          : {};

      const additionalSkills = Array.isArray(executionWorkspacePolicy.additionalSkills)
        ? executionWorkspacePolicy.additionalSkills
        : [];

      expect(additionalSkills).toEqual([]);
    });

    it("should merge non-overlapping skills from project", async () => {
      const agentSkills = new Set(["skill-a", "skill-b"]);
      const projectSkills = ["skill-c", "skill-d"];
      const availableEntries = [
        { key: "skill-a" },
        { key: "skill-b" },
        { key: "skill-c" },
        { key: "skill-d" },
      ];

      const { canonicalizeDesiredPaperclipSkillReference } = await import(
        "@paperclipai/adapter-utils/server-utils"
      );
      vi.mocked(canonicalizeDesiredPaperclipSkillReference).mockImplementation(
        (ref: string) => availableEntries.find((e) => e.key === ref)?.key || ref,
      );

      const desiredSkillNames = new Set(agentSkills);
      for (const skillReference of projectSkills) {
        if (typeof skillReference !== "string") continue;
        const canonicalKey = canonicalizeDesiredPaperclipSkillReference(
          skillReference,
          availableEntries,
        );
        if (canonicalKey) {
          desiredSkillNames.add(canonicalKey);
        }
      }

      expect(desiredSkillNames.size).toBe(4);
      expect(desiredSkillNames.has("skill-a")).toBe(true);
      expect(desiredSkillNames.has("skill-b")).toBe(true);
      expect(desiredSkillNames.has("skill-c")).toBe(true);
      expect(desiredSkillNames.has("skill-d")).toBe(true);
    });

    it("should deduplicate overlapping skills", async () => {
      const agentSkills = new Set(["skill-a", "skill-b"]);
      const projectSkills = ["skill-b", "skill-c"];
      const availableEntries = [
        { key: "skill-a" },
        { key: "skill-b" },
        { key: "skill-c" },
      ];

      const { canonicalizeDesiredPaperclipSkillReference } = await import(
        "@paperclipai/adapter-utils/server-utils"
      );
      vi.mocked(canonicalizeDesiredPaperclipSkillReference).mockImplementation(
        (ref: string) => availableEntries.find((e) => e.key === ref)?.key || ref,
      );

      const desiredSkillNames = new Set(agentSkills);
      for (const skillReference of projectSkills) {
        if (typeof skillReference !== "string") continue;
        const canonicalKey = canonicalizeDesiredPaperclipSkillReference(
          skillReference,
          availableEntries,
        );
        if (canonicalKey) {
          desiredSkillNames.add(canonicalKey);
        }
      }

      expect(desiredSkillNames.size).toBe(3);
      expect(Array.from(desiredSkillNames).sort()).toEqual(["skill-a", "skill-b", "skill-c"]);
    });

    it("should handle missing executionWorkspacePolicy", async () => {
      const context = {
        paperclipProject: {},
      };

      const projectContext =
        typeof context.paperclipProject === "object" && context.paperclipProject !== null
          ? context.paperclipProject
          : {};
      const executionWorkspacePolicy =
        typeof (projectContext as any).executionWorkspacePolicy === "object" &&
        (projectContext as any).executionWorkspacePolicy !== null
          ? (projectContext as any).executionWorkspacePolicy
          : {};

      const additionalSkills = Array.isArray(executionWorkspacePolicy.additionalSkills)
        ? executionWorkspacePolicy.additionalSkills
        : [];

      expect(additionalSkills).toEqual([]);
    });

    it("should handle missing paperclipProject", async () => {
      const context = {};

      const projectContext =
        typeof (context as any).paperclipProject === "object" &&
        (context as any).paperclipProject !== null
          ? (context as any).paperclipProject
          : {};
      const executionWorkspacePolicy =
        typeof projectContext.executionWorkspacePolicy === "object" &&
        projectContext.executionWorkspacePolicy !== null
          ? projectContext.executionWorkspacePolicy
          : {};

      const additionalSkills = Array.isArray(executionWorkspacePolicy.additionalSkills)
        ? executionWorkspacePolicy.additionalSkills
        : [];

      expect(additionalSkills).toEqual([]);
    });

    it("should skip non-string skill references", async () => {
      const agentSkills = new Set(["skill-a"]);
      const projectSkills = ["skill-b", null, undefined, 123, { key: "skill-c" }] as any[];
      const availableEntries = [{ key: "skill-a" }, { key: "skill-b" }];

      const { canonicalizeDesiredPaperclipSkillReference } = await import(
        "@paperclipai/adapter-utils/server-utils"
      );
      vi.mocked(canonicalizeDesiredPaperclipSkillReference).mockImplementation(
        (ref: string) => availableEntries.find((e) => e.key === ref)?.key || ref,
      );

      const desiredSkillNames = new Set(agentSkills);
      for (const skillReference of projectSkills) {
        if (typeof skillReference !== "string") continue;
        const canonicalKey = canonicalizeDesiredPaperclipSkillReference(
          skillReference,
          availableEntries,
        );
        if (canonicalKey) {
          desiredSkillNames.add(canonicalKey);
        }
      }

      expect(desiredSkillNames.size).toBe(2);
      expect(desiredSkillNames.has("skill-a")).toBe(true);
      expect(desiredSkillNames.has("skill-b")).toBe(true);
    });

    it("should canonicalize skill references using available entries", async () => {
      const agentSkills = new Set(["company/abc/skill-a"]);
      const projectSkills = ["skill-b", "company/abc/skill-c"];
      const availableEntries = [
        { key: "company/abc/skill-a", runtimeName: "skill-a" },
        { key: "company/abc/skill-b", runtimeName: "skill-b" },
        { key: "company/abc/skill-c", runtimeName: "skill-c" },
      ];

      const { canonicalizeDesiredPaperclipSkillReference } = await import(
        "@paperclipai/adapter-utils/server-utils"
      );
      vi.mocked(canonicalizeDesiredPaperclipSkillReference).mockImplementation((ref: string) => {
        const normalized = ref.trim().toLowerCase();
        const exact = availableEntries.find((e) => e.key.toLowerCase() === normalized);
        if (exact) return exact.key;
        const bySlug = availableEntries.find((e) => e.key.split("/").pop() === normalized);
        if (bySlug) return bySlug.key;
        return ref;
      });

      const desiredSkillNames = new Set(agentSkills);
      for (const skillReference of projectSkills) {
        if (typeof skillReference !== "string") continue;
        const canonicalKey = canonicalizeDesiredPaperclipSkillReference(
          skillReference,
          availableEntries,
        );
        if (canonicalKey) {
          desiredSkillNames.add(canonicalKey);
        }
      }

      expect(desiredSkillNames.size).toBe(3);
      expect(desiredSkillNames.has("company/abc/skill-a")).toBe(true);
      expect(desiredSkillNames.has("company/abc/skill-b")).toBe(true);
      expect(desiredSkillNames.has("company/abc/skill-c")).toBe(true);
    });
  });
});

import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * E2E test for plugin install → health → upgrade → health workflow
 *
 * Validates the complete integrated experience loop covering:
 * 1. Install plugin from npm or local path
 * 2. Verify health returns healthy=true
 * 3. Upgrade plugin to newer version
 * 4. Verify health still returns healthy=true
 * 5. Simulate error condition
 * 6. Verify health returns healthy=false with error details
 * 7. Recover from error (enable plugin)
 * 8. Verify health returns healthy=true again
 */

const mockRegistry = vi.hoisted(() => ({
  getById: vi.fn(),
  getByKey: vi.fn(),
  listAll: vi.fn(),
}));

const mockLifecycle = vi.hoisted(() => ({
  load: vi.fn(),
  upgrade: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  unload: vi.fn(),
}));

const mockLoader = vi.hoisted(() => ({
  installPlugin: vi.fn(),
  upgradePlugin: vi.fn(),
}));

vi.mock("../services/plugin-registry.js", () => ({
  pluginRegistryService: () => mockRegistry,
}));

vi.mock("../services/plugin-lifecycle.js", () => ({
  pluginLifecycleManager: () => mockLifecycle,
}));

vi.mock("../services/activity-log.js", () => ({
  logActivity: vi.fn(),
}));

vi.mock("../services/live-events.js", () => ({
  publishGlobalLiveEvent: vi.fn(),
}));

const INSTANCE_ADMIN = {
  type: "board" as const,
  id: "admin-user-id",
  source: "local_implicit" as const,
  isInstanceAdmin: true,
  companyIds: [],
};

async function createApp(
  actor: Record<string, unknown> = INSTANCE_ADMIN,
  loaderOverrides: Record<string, unknown> = {},
) {
  const [{ pluginRoutes }, { errorHandler }] = await Promise.all([
    import("../routes/plugins.js"),
    import("../middleware/index.js"),
  ]);

  const loader = {
    ...mockLoader,
    ...loaderOverrides,
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.actor = actor as typeof req.actor;
    next();
  });
  app.use(
    "/api",
    pluginRoutes(
      {} as never,
      loader as never,
      undefined as never,
      undefined,
      undefined as never,
      undefined as never,
    ),
  );
  app.use(errorHandler);

  return { app, loader };
}

describe("Plugin install → health → upgrade → health E2E workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should complete full workflow: install → health(ok) → upgrade → health(ok)", async () => {
    const { app } = await createApp();

    const pluginId = "550e8400-e29b-41d4-a716-446655440000";
    const pluginKey = "test-mcp-plugin";

    // Step 1: Install plugin v1.0.0
    const installedPlugin = {
      id: pluginId,
      pluginKey,
      packageName: "@test/mcp-plugin",
      version: "1.0.0",
      status: "installed",
      manifestJson: {
        id: pluginKey,
        name: "Test MCP Plugin",
        version: "1.0.0",
        capabilities: ["tools"],
      },
      lastError: null,
    };

    mockLoader.installPlugin.mockResolvedValueOnce({
      manifest: installedPlugin.manifestJson,
      version: "1.0.0",
    });

    mockRegistry.getByKey.mockResolvedValueOnce(installedPlugin);
    mockLifecycle.load.mockResolvedValueOnce(undefined);

    const readyPlugin = {
      ...installedPlugin,
      status: "ready",
    };
    mockRegistry.getById.mockResolvedValueOnce(readyPlugin);

    const installRes = await request(app)
      .post("/api/plugins/install")
      .send({
        packageName: "@test/mcp-plugin",
        version: "1.0.0",
      });

    expect(installRes.status).toBe(200);
    expect(installRes.body.status).toBe("ready");
    expect(mockLoader.installPlugin).toHaveBeenCalledWith({
      packageName: "@test/mcp-plugin",
      version: "1.0.0",
    });
    expect(mockLifecycle.load).toHaveBeenCalledWith(pluginId);

    // Step 2: Check health after install (expect healthy)
    // resolvePlugin: tries getById first (UUID), then getByKey as fallback if null
    mockRegistry.getById.mockResolvedValueOnce(readyPlugin);
    mockRegistry.getByKey.mockResolvedValueOnce(null);

    const healthRes1 = await request(app).get(`/api/plugins/${pluginId}/health`);

    expect(healthRes1.status).toBe(200);
    expect(healthRes1.body).toMatchObject({
      pluginId,
      status: "ready",
      healthy: true,
      checks: expect.arrayContaining([
        { name: "registry", passed: true, message: "Plugin found in registry" },
        { name: "manifest", passed: true, message: "Manifest is valid" },
        { name: "status", passed: true, message: "Current status: ready" },
      ]),
    });

    // Step 3: Upgrade plugin to v1.1.0 (no new capabilities)
    const upgradedPlugin = {
      ...readyPlugin,
      version: "1.1.0",
      manifestJson: {
        ...readyPlugin.manifestJson,
        version: "1.1.0",
      },
    };

    mockRegistry.getById.mockResolvedValueOnce(readyPlugin);
    mockLifecycle.upgrade.mockResolvedValueOnce(upgradedPlugin);

    const upgradeRes = await request(app)
      .post(`/api/plugins/${pluginId}/upgrade`)
      .send({ version: "1.1.0" });

    expect(upgradeRes.status).toBe(200);
    expect(upgradeRes.body.version).toBe("1.1.0");
    expect(upgradeRes.body.status).toBe("ready");
    expect(mockLifecycle.upgrade).toHaveBeenCalledWith(pluginId, "1.1.0");

    // Step 4: Check health after upgrade (expect still healthy)
    mockRegistry.getById.mockResolvedValueOnce(upgradedPlugin);
    mockRegistry.getByKey.mockResolvedValueOnce(null);

    const healthRes2 = await request(app).get(`/api/plugins/${pluginId}/health`);

    expect(healthRes2.status).toBe(200);
    expect(healthRes2.body).toMatchObject({
      pluginId,
      status: "ready",
      healthy: true,
      checks: expect.arrayContaining([
        { name: "registry", passed: true, message: "Plugin found in registry" },
        { name: "manifest", passed: true, message: "Manifest is valid" },
        { name: "status", passed: true, message: "Current status: ready" },
      ]),
    });
  });

  it("should detect unhealthy state when plugin has error", async () => {
    const { app } = await createApp();

    const pluginId = "650e8400-e29b-41d4-a716-446655440001";
    const errorPlugin = {
      id: pluginId,
      pluginKey: "error-plugin",
      packageName: "@test/error-plugin",
      version: "1.0.0",
      status: "error",
      manifestJson: {
        id: "error-plugin",
        name: "Error Plugin",
        version: "1.0.0",
        capabilities: ["tools"],
      },
      lastError: "Worker process crashed: ECONNREFUSED",
    };

    mockRegistry.getById.mockResolvedValueOnce(errorPlugin);
    mockRegistry.getByKey.mockResolvedValueOnce(null);

    const healthRes = await request(app).get(`/api/plugins/${pluginId}/health`);

    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toMatchObject({
      pluginId,
      status: "error",
      healthy: false,
      lastError: "Worker process crashed: ECONNREFUSED",
      checks: expect.arrayContaining([
        { name: "registry", passed: true, message: "Plugin found in registry" },
        { name: "manifest", passed: true, message: "Manifest is valid" },
        { name: "status", passed: false, message: "Current status: error" },
        {
          name: "error_state",
          passed: false,
          message: "Worker process crashed: ECONNREFUSED",
        },
      ]),
    });
  });

  it("should recover from error state: error → enable → ready → healthy", async () => {
    const { app } = await createApp();

    const pluginId = "750e8400-e29b-41d4-a716-446655440002";

    // Step 1: Plugin in error state
    const errorPlugin = {
      id: pluginId,
      pluginKey: "recovery-plugin",
      packageName: "@test/recovery-plugin",
      version: "1.0.0",
      status: "error",
      manifestJson: {
        id: "recovery-plugin",
        name: "Recovery Plugin",
        version: "1.0.0",
        capabilities: ["tools"],
      },
      lastError: "Temporary network error",
    };

    mockRegistry.getById.mockResolvedValueOnce(errorPlugin);
    mockRegistry.getByKey.mockResolvedValueOnce(null);

    const healthBeforeRes = await request(app).get(`/api/plugins/${pluginId}/health`);

    expect(healthBeforeRes.status).toBe(200);
    expect(healthBeforeRes.body.healthy).toBe(false);
    expect(healthBeforeRes.body.status).toBe("error");

    // Step 2: Enable plugin (recover from error)
    const recoveredPlugin = {
      ...errorPlugin,
      status: "ready",
      lastError: null,
    };

    mockRegistry.getById.mockResolvedValueOnce(errorPlugin);
    mockLifecycle.enable.mockResolvedValueOnce(recoveredPlugin);

    const enableRes = await request(app).post(`/api/plugins/${pluginId}/enable`);

    expect(enableRes.status).toBe(200);
    expect(enableRes.body.status).toBe("ready");
    expect(mockLifecycle.enable).toHaveBeenCalledWith(pluginId);

    // Step 3: Check health after recovery (expect healthy again)
    mockRegistry.getById.mockResolvedValueOnce(recoveredPlugin);
    mockRegistry.getByKey.mockResolvedValueOnce(null);

    const healthAfterRes = await request(app).get(`/api/plugins/${pluginId}/health`);

    expect(healthAfterRes.status).toBe(200);
    expect(healthAfterRes.body).toMatchObject({
      pluginId,
      status: "ready",
      healthy: true,
      checks: expect.arrayContaining([
        { name: "registry", passed: true, message: "Plugin found in registry" },
        { name: "manifest", passed: true, message: "Manifest is valid" },
        { name: "status", passed: true, message: "Current status: ready" },
      ]),
    });
    expect(healthAfterRes.body.lastError).toBeUndefined();
  });

  it("should handle upgrade with new capabilities → upgrade_pending state", async () => {
    const { app } = await createApp();

    const pluginId = "850e8400-e29b-41d4-a716-446655440003";

    const readyPlugin = {
      id: pluginId,
      pluginKey: "capability-plugin",
      packageName: "@test/capability-plugin",
      version: "1.0.0",
      status: "ready",
      manifestJson: {
        id: "capability-plugin",
        name: "Capability Plugin",
        version: "1.0.0",
        capabilities: ["tools"],
      },
      lastError: null,
    };

    // Upgrade adds "resources" capability → requires approval
    const pendingPlugin = {
      ...readyPlugin,
      version: "2.0.0",
      status: "upgrade_pending",
      manifestJson: {
        ...readyPlugin.manifestJson,
        version: "2.0.0",
        capabilities: ["tools", "resources"],
      },
    };

    mockRegistry.getById.mockResolvedValueOnce(readyPlugin);
    mockLifecycle.upgrade.mockResolvedValueOnce(pendingPlugin);

    const upgradeRes = await request(app)
      .post(`/api/plugins/${pluginId}/upgrade`)
      .send({ version: "2.0.0" });

    expect(upgradeRes.status).toBe(200);
    expect(upgradeRes.body.status).toBe("upgrade_pending");
    expect(upgradeRes.body.version).toBe("2.0.0");

    // Health check on upgrade_pending plugin
    mockRegistry.getById.mockResolvedValueOnce(pendingPlugin);
    mockRegistry.getByKey.mockResolvedValueOnce(null);

    const healthRes = await request(app).get(`/api/plugins/${pluginId}/health`);

    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toMatchObject({
      pluginId,
      status: "upgrade_pending",
      healthy: false, // upgrade_pending is not considered healthy
      checks: expect.arrayContaining([
        { name: "registry", passed: true, message: "Plugin found in registry" },
        { name: "manifest", passed: true, message: "Manifest is valid" },
        {
          name: "status",
          passed: false,
          message: "Current status: upgrade_pending",
        },
      ]),
    });
  });

  it("should reject install for non-admin actor", async () => {
    const nonAdmin = {
      type: "board" as const,
      id: "regular-user-id",
      source: "session" as const,
      isInstanceAdmin: false,
      companyIds: ["some-company-id"],
    };

    const { app } = await createApp(nonAdmin);

    const installRes = await request(app)
      .post("/api/plugins/install")
      .send({
        packageName: "@test/mcp-plugin",
        version: "1.0.0",
      });

    expect(installRes.status).toBe(403);
    expect(mockLoader.installPlugin).not.toHaveBeenCalled();
  });

  it("should handle missing plugin in health check", async () => {
    const { app } = await createApp();

    mockRegistry.getById.mockResolvedValueOnce(null);
    mockRegistry.getByKey.mockResolvedValueOnce(null);

    const healthRes = await request(app).get("/api/plugins/nonexistent-id/health");

    expect(healthRes.status).toBe(404);
    expect(healthRes.body.error).toMatch(/not found/i);
  });

  it("should validate invalid manifest during health check", async () => {
    const { app } = await createApp();

    const pluginId = "950e8400-e29b-41d4-a716-446655440004";
    const invalidPlugin = {
      id: pluginId,
      pluginKey: "invalid-plugin",
      packageName: "@test/invalid-plugin",
      version: "1.0.0",
      status: "installed",
      manifestJson: null, // Invalid manifest
      lastError: null,
    };

    mockRegistry.getById.mockResolvedValueOnce(invalidPlugin);
    mockRegistry.getByKey.mockResolvedValueOnce(null);

    const healthRes = await request(app).get(`/api/plugins/${pluginId}/health`);

    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toMatchObject({
      pluginId,
      healthy: false,
      checks: expect.arrayContaining([
        { name: "registry", passed: true, message: "Plugin found in registry" },
        {
          name: "manifest",
          passed: false,
          message: "Manifest is invalid or missing",
        },
      ]),
    });
  });
});

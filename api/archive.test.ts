import process from "node:process";
import { beforeEach, describe, expect, it, vi } from "vitest";
import archive from "./archive";

const mocks = vi.hoisted(() => ({
  getBlob: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock("@vercel/blob", () => ({
  get: mocks.getBlob,
}));

vi.mock("@supabase/auth-js", () => ({
  AuthClient: class {
    getUser = mocks.getUser;
  },
}));

describe("archive function authentication", () => {
  beforeEach(() => {
    process.env.VITE_SUPABASE_URL = "https://example.supabase.co";
    process.env.VITE_SUPABASE_ANON_KEY = "test-anon-key";
    process.env.VERCEL = "1";
    process.env.VERCEL_ENV = "preview";
    process.env.NODE_ENV = "test";
    delete process.env.VERCEL_URL;
    mocks.getBlob.mockReset();
    mocks.getUser.mockReset();
  });

  it("rejects requests without a bearer token before reading the Blob", async () => {
    const response = await archive.fetch(new Request("https://example.test/api/archive"));

    expect(response.status).toBe(401);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.getBlob).not.toHaveBeenCalled();
  });

  it("rejects invalid Supabase sessions before reading the Blob", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: null },
      error: Object.assign(new Error("Invalid token"), { status: 401 }),
    });

    const response = await archive.fetch(
      new Request("https://example.test/api/archive", {
        headers: { Authorization: "Bearer invalid-token" },
      }),
    );

    expect(response.status).toBe(401);
    expect(mocks.getUser).toHaveBeenCalledWith("invalid-token");
    expect(mocks.getBlob).not.toHaveBeenCalled();
  });

  it("requires authentication in local development", async () => {
    process.env.NODE_ENV = "development";
    const response = await archive.fetch(new Request("http://127.0.0.1:3000/api/archive"));

    expect(response.status).toBe(401);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.getBlob).not.toHaveBeenCalled();
  });

  it("keeps authentication enabled for production Vercel functions", async () => {
    process.env.VERCEL_ENV = "production";
    process.env.NODE_ENV = "development";

    const response = await archive.fetch(new Request("https://example.test/api/archive"));

    expect(response.status).toBe(401);
    expect(mocks.getBlob).not.toHaveBeenCalled();
  });

  it("keeps authentication enabled for remote development deployments", async () => {
    process.env.VERCEL_ENV = "development";
    process.env.NODE_ENV = "development";
    process.env.VERCEL_URL = "familytree-development.vercel.app";

    const response = await archive.fetch(new Request("https://example.test/api/archive"));

    expect(response.status).toBe(401);
    expect(mocks.getBlob).not.toHaveBeenCalled();
  });

  it("reads the private Blob only after Supabase authenticates the user", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "invited-user" } },
      error: null,
    });
    mocks.getBlob.mockResolvedValue({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("private archive"));
          controller.close();
        },
      }),
    });

    const response = await archive.fetch(
      new Request("https://example.test/api/archive", {
        headers: { Authorization: "Bearer valid-token" },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("private archive");
    expect(mocks.getBlob).toHaveBeenCalledWith("family-archive.ged", {
      access: "private",
    });
  });
});

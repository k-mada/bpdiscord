// @vitest-environment jsdom
import { renderHook, waitFor, act } from "@testing-library/react";
import { useMflvJob } from "../hooks/useMflvJob";
import { apiService } from "../services/api";
import { ApiError } from "../lib/apiError";

vi.mock("../services/api");
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ token: "t", user: null }),
}));

const installFakeLocalStorage = () => {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  } as Storage;
  Object.defineProperty(globalThis, "localStorage", {
    value: fake,
    writable: true,
    configurable: true,
  });
};

describe("useMflvJob", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    installFakeLocalStorage();
  });

  it("on 409 adopts the running job the server names", async () => {
    vi.mocked(apiService.triggerMflvJob).mockRejectedValue(
      new ApiError("Another snapshot job is already running", 409),
    );
    vi.mocked(apiService.getLatestMflvJobs).mockResolvedValue({
      data: {
        vulture_snapshot: null,
        vulture_wayback: {
          id: "running-1",
          kind: "vulture_wayback",
          status: "running",
        },
      },
    } as never);
    const { result } = renderHook(() => useMflvJob());
    await act(async () => {
      await result.current.trigger("vulture_snapshot");
    });
    await waitFor(() => expect(result.current.job?.id).toBe("running-1"));
    expect(result.current.job?.kind).toBe("vulture_wayback");
    expect(result.current.error).toBeNull();
    expect(localStorage.getItem("mflv-job")).toBe("running-1");
  });
});

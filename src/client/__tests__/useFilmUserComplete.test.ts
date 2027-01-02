import { renderHook, waitFor } from "@testing-library/react";
import { useFilmUserComplete } from "../hooks/useFilmUserComplete";
import { apiService } from "../services/api";
import type { FilmUserComplete } from "../types";

vi.mock("../services/api", () => ({
  apiService: { getFilmUserComplete: vi.fn() },
}));

const complete = (username: string): FilmUserComplete => ({
  username,
  displayName: null,
  followers: 0,
  following: 0,
  numberOfLists: 0,
  totalRatings: 0,
  totalWatched: 0,
  ratings: [],
  source: "db",
  success: true,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiService.getFilmUserComplete).mockImplementation(
    async (username: string) => ({ data: complete(username) }),
  );
});

describe("useFilmUserComplete", () => {
  it("skips the request for a null username", () => {
    const { result } = renderHook(() => useFilmUserComplete(null));

    expect(result.current).toMatchObject({ data: null, error: null, loading: false });
    expect(apiService.getFilmUserComplete).not.toHaveBeenCalled();
  });

  it("loads the payload and passes an abort signal", async () => {
    const { result } = renderHook(() => useFilmUserComplete("alice"));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toEqual(complete("alice"));
    expect(apiService.getFilmUserComplete).toHaveBeenCalledWith(
      "alice",
      expect.any(AbortSignal),
    );
  });

  it("never shows the previous user's payload while the next one loads", async () => {
    const { result, rerender } = renderHook(
      ({ username }) => useFilmUserComplete(username),
      { initialProps: { username: "alice" } },
    );
    await waitFor(() => expect(result.current.data?.username).toBe("alice"));

    rerender({ username: "bob" });

    expect(result.current).toMatchObject({ data: null, error: null, loading: true });
    await waitFor(() => expect(result.current.data?.username).toBe("bob"));
  });

  it("reports a failed request", async () => {
    vi.mocked(apiService.getFilmUserComplete).mockRejectedValue(
      new Error("boom"),
    );

    const { result } = renderHook(() => useFilmUserComplete("alice"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe("boom");
    expect(result.current.data).toBeNull();
  });
});

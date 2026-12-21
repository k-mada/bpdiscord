import { renderHook, waitFor } from "@testing-library/react";
import { useMflNewFilm } from "../hooks/useMflNewFilm";
import { apiService } from "../services/api";
import { ApiError } from "../lib/apiError";
import { describeFetchHookLifecycle } from "./helpers/hookTestFactory";
import type { MFLNewFilmDetail } from "../types";

vi.mock("../services/api", () => ({
  apiService: { getMflNewFilm: vi.fn() },
}));

const mockFilm: MFLNewFilmDetail = {
  filmSlug: "sinners",
  title: "Sinners",
  vultureTitle: "Sinners",
  price: 30,
  releaseDate: "2026-11-20",
  snapshot: null,
  official: null,
  boxOffice: { atCutoff: null, now: null },
  split: null,
  thisWeek: null,
  awardsThisWeek: null,
  owners: [],
};

describe("useMflNewFilm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describeFetchHookLifecycle({
    name: "useMflNewFilm",
    useHook: () => useMflNewFilm("sinners"),
    dataField: "data",
    mockFetchFn: vi.mocked(apiService.getMflNewFilm),
    mockData: mockFilm,
    wrapResponse: (data) => ({ data }),
    expectedError: "Failed to load film",
    emptyValue: null,
  });

  it("requests the given slug", async () => {
    vi.mocked(apiService.getMflNewFilm).mockResolvedValue({ data: mockFilm });
    const { result } = renderHook(() => useMflNewFilm("sinners"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(apiService.getMflNewFilm).toHaveBeenCalledWith("sinners", expect.any(AbortSignal));
  });

  it("says the film was not found on a 404", async () => {
    vi.mocked(apiService.getMflNewFilm).mockRejectedValue(new ApiError("Film not found", 404));
    const { result } = renderHook(() => useMflNewFilm("nope"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe("Film not found.");
  });

  it.each(["has space", "a/b", ""])("says %j is not found without a request", async (slug) => {
    const { result } = renderHook(() => useMflNewFilm(slug));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe("Film not found.");
    expect(apiService.getMflNewFilm).not.toHaveBeenCalled();
  });
});

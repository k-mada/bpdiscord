import { renderHook, waitFor, act } from "@testing-library/react";
import { useMflNewStandings } from "../hooks/useMflNewStandings";
import { apiService } from "../services/api";
import { describeFetchHookLifecycle } from "./helpers/hookTestFactory";
import type { MFLNewStandings } from "../types";

vi.mock("../services/api", () => ({
  apiService: { getMflNewStandings: vi.fn() },
}));

const mockStandings: MFLNewStandings = {
  league: "bigpicdiscord",
  snapshot: {
    id: 1,
    capturedAt: "2026-12-04T10:00:00.000Z",
    vultureUpdatedOn: "2026-12-03",
    scoreCutoff: "2026-11-30",
    source: "live",
  },
  boxOfficeThrough: null,
  rows: [
    {
      rank: 1,
      playerId: 7,
      displayName: "Rooney",
      officialTotal: 143,
      movement: null,
      boxOffice: null,
      awards: null,
      thisWeek: null,
    currentTotal: null,
    currentRank: null,
    currentBoxOffice: null,
    currentAwards: null,
    },
  ],
};

describe("useMflNewStandings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describeFetchHookLifecycle({
    name: "useMflNewStandings",
    useHook: () => useMflNewStandings(),
    dataField: "data",
    mockFetchFn: vi.mocked(apiService.getMflNewStandings),
    mockData: mockStandings,
    wrapResponse: (data) => ({ data }),
    expectedError: "Failed to load standings",
    emptyValue: null,
  });

  it("refetch issues a second request", async () => {
    vi.mocked(apiService.getMflNewStandings).mockResolvedValue({
      data: mockStandings,
    });
    const { result } = renderHook(() => useMflNewStandings());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.refetch();
    });

    expect(apiService.getMflNewStandings).toHaveBeenCalledTimes(2);
  });
});

import { renderHook, waitFor } from "@testing-library/react";
import { useMflNewMember } from "../hooks/useMflNewMember";
import { apiService } from "../services/api";
import { ApiError } from "../lib/apiError";
import { describeFetchHookLifecycle } from "./helpers/hookTestFactory";
import type { MFLNewMemberRoster } from "../types";

vi.mock("../services/api", () => ({
  apiService: { getMflNewMember: vi.fn() },
}));

const mockRoster: MFLNewMemberRoster = {
  playerId: 7,
  displayName: "Rooney",
  leagueName: "bigpicdiscord",
  snapshot: { id: 3, vultureUpdatedOn: "2026-12-04" },
  officialTotal: 143,
  pointsAvailable: true,
  films: [
    {
      vultureTitle: "Hamnet",
      filmSlug: "hamnet",
      price: 25,
      points: 143,
      boxOffice: null,
      awards: null,
      thisWeek: null,
      awardsThisWeek: null,
    },
  ],
};

describe("useMflNewMember", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describeFetchHookLifecycle({
    name: "useMflNewMember",
    useHook: () => useMflNewMember("7"),
    dataField: "data",
    mockFetchFn: vi.mocked(apiService.getMflNewMember),
    mockData: mockRoster,
    wrapResponse: (data) => ({ data }),
    expectedError: "Failed to load member",
    emptyValue: null,
  });

  it("requests the given player", async () => {
    vi.mocked(apiService.getMflNewMember).mockResolvedValue({ data: mockRoster });
    const { result } = renderHook(() => useMflNewMember("7"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(apiService.getMflNewMember).toHaveBeenCalledWith(7, expect.any(AbortSignal));
  });

  it("says the member was not found on a 404", async () => {
    vi.mocked(apiService.getMflNewMember).mockRejectedValue(
      new ApiError("Member not found", 404),
    );
    const { result } = renderHook(() => useMflNewMember("999"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe("Member not found.");
  });

  it.each(["abc", "0", "1e3", "7abc"])(
    "says %s is not found without a request",
    async (playerId) => {
      const { result } = renderHook(() => useMflNewMember(playerId));
      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.error).toBe("Member not found.");
      expect(apiService.getMflNewMember).not.toHaveBeenCalled();
    },
  );
});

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
  films: [{ vultureTitle: "Hamnet", filmSlug: "hamnet", price: 25, points: 143 }],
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

  it.each([
    ["999", 404],
    ["abc", 400],
  ])("says the member was not found for %s (%i)", async (playerId, status) => {
    vi.mocked(apiService.getMflNewMember).mockRejectedValue(
      new ApiError("Member not found", status),
    );
    const { result } = renderHook(() => useMflNewMember(playerId));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe("Member not found.");
  });
});

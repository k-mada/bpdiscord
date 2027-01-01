import { render, screen, waitFor } from "@testing-library/react";

vi.mock("../services/api", () => ({
  apiService: { getDiaryPace: vi.fn() },
}));

import DiaryPaceCard from "../components/DiaryPaceCard";
import { apiService } from "../services/api";

const getDiaryPace = vi.mocked(apiService.getDiaryPace);

describe("DiaryPaceCard", () => {
  beforeEach(() => {
    getDiaryPace.mockReset();
  });

  it("shows the projection, the logs so far and the sync date", async () => {
    getDiaryPace.mockResolvedValue({
      data: { year: 2027, asOf: "2027-02-28", logged: 1059, projected: 6551 },
    });

    render(<DiaryPaceCard username="kevin" />);

    expect(await screen.findByText("6,551")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2027 pace" })).toBeInTheDocument();
    expect(screen.getByText("1,059 logged through Feb 28, rewatches included")).toBeInTheDocument();
    expect(getDiaryPace).toHaveBeenCalledWith("kevin", expect.any(AbortSignal));
  });

  it("renders nothing while the projection is gated", async () => {
    getDiaryPace.mockResolvedValue({ data: null });

    const { container } = render(<DiaryPaceCard username="kevin" />);

    await waitFor(() => expect(getDiaryPace).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("renders nothing when the request fails", async () => {
    getDiaryPace.mockRejectedValue(new Error("boom"));

    const { container } = render(<DiaryPaceCard username="kevin" />);

    await waitFor(() => expect(getDiaryPace).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

import { fireEvent, render, screen } from "@testing-library/react";

import EventAdminPage from "../components/events/EventAdminPage";
import apiService from "../services/api";
import type { AwardShow, EventSummary } from "../types";

vi.mock("../services/api");
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ token: "tok" }),
}));

const oscars: AwardShow = { id: "1", name: "The Oscars", slug: "oscars", description: null };
const event = {
  id: "e1",
  slug: "oscars-2027",
  awardShowName: "Oscars 2027",
  year: 2027,
  status: "active",
} as EventSummary;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiService.getEvents).mockResolvedValue({ data: [event] });
});

describe("EventAdminPage", () => {
  it("keeps the events list on screen while the award shows reload after a create", async () => {
    vi.mocked(apiService.getAwardShows)
      .mockResolvedValueOnce({ data: [oscars] })
      .mockReturnValueOnce(new Promise(() => {}));
    vi.mocked(apiService.createAwardShow).mockResolvedValue({
      data: { id: "2", name: "BAFTAs", slug: "baftas", description: null },
    });
    render(<EventAdminPage />);
    fireEvent.click(await screen.findByRole("button", { name: "New Award Show" }));

    fireEvent.change(screen.getByLabelText(/name/i), { target: { value: "BAFTAs" } });
    fireEvent.change(screen.getByLabelText(/slug/i), { target: { value: "baftas" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Award Show" }));

    expect(await screen.findByText("Award show created")).toBeInTheDocument();
    expect(screen.getByText("Oscars 2027")).toBeInTheDocument();
    expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
  });
});

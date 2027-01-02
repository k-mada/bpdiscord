import { fireEvent, render, screen } from "@testing-library/react";
import ScoringReference from "../components/MovieFantasyLeague/ScoringReference";
import apiService from "../services/api";
import type { MFLScoringMetric } from "../types";

vi.mock("../services/api");

const metric = (
  metricId: number,
  metricName: string,
  category: string,
  scoringCondition: string,
): MFLScoringMetric => ({
  metricId,
  metric: metricName,
  metricName,
  category,
  scoringCondition,
  pointValue: 5,
});

const METRICS = [
  metric(1, "Oscars", "Best Picture", "nomination"),
  metric(2, "Oscars", "Best Director", "win"),
  metric(3, "gross", "domestic", "threshold"),
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiService.getMflScoringMetrics).mockResolvedValue({
    data: METRICS,
  });
});

describe("ScoringReference", () => {
  it("groups the metrics without loading the catalogue", async () => {
    render(<ScoringReference />);

    expect(await screen.findByRole("cell", { name: "Oscars" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "gross" })).toBeInTheDocument();
    expect(apiService.getMflMovies).not.toHaveBeenCalled();
  });

  it("filters to wins only, dropping groups left empty", async () => {
    render(<ScoringReference />);
    await screen.findByRole("cell", { name: "Oscars" });

    fireEvent.click(screen.getByLabelText("Show wins only"));

    expect(screen.getByText("Best Director (win)")).toBeInTheDocument();
    expect(screen.queryByText("Best Picture (nomination)")).not.toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "gross" })).not.toBeInTheDocument();
  });

  it("shows nominations and wins together when both filters are on", async () => {
    render(<ScoringReference />);
    await screen.findByRole("cell", { name: "Oscars" });

    fireEvent.click(screen.getByLabelText("Show nominations only"));
    fireEvent.click(screen.getByLabelText("Show wins only"));

    expect(screen.getByText("Best Director (win)")).toBeInTheDocument();
    expect(screen.getByText("Best Picture (nomination)")).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "gross" })).not.toBeInTheDocument();
  });
});

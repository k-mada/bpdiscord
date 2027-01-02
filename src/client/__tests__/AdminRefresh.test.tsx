import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import AdminRefresh from "../components/AdminRefresh";
import { useRefreshJob } from "../hooks/useRefreshJob";

vi.mock("../hooks/useRefreshJob");

const trigger = vi.fn();

beforeEach(() => {
  trigger.mockReset();
  vi.mocked(useRefreshJob).mockReturnValue({
    job: null,
    error: null,
    isTriggering: false,
    isCancelling: false,
    trigger,
    cancel: vi.fn(),
  });
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminRefresh />
    </MemoryRouter>,
  );

describe("AdminRefresh backfill year", () => {
  it("offers None, then last year down to 2011", () => {
    renderPage();
    const options = screen
      .getAllByRole("option")
      .map((o) => o.textContent);
    const lastYear = new Date().getFullYear() - 1;
    expect(options[0]).toBe("None");
    expect(options[1]).toBe(String(lastYear));
    expect(options.at(-1)).toBe("2011");
    expect(options).toHaveLength(lastYear - 2011 + 2);
  });

  it("sends nothing when None is selected", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Run refresh" }));
    expect(trigger).toHaveBeenCalledWith(undefined);
  });

  it("sends the selected year", async () => {
    renderPage();
    await userEvent.selectOptions(screen.getByLabelText("Backfill diary year"), "2019");
    await userEvent.click(screen.getByRole("button", { name: "Run refresh" }));
    expect(trigger).toHaveBeenCalledWith([2019]);
  });
});

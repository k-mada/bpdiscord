import { fireEvent, render, screen } from "@testing-library/react";
import SplitBar from "../components/MflNew/SplitBar";

const LABEL = "Box office: 40 points, awards: 60 points";

const renderBar = () => render(<SplitBar boxOffice={40} awards={60} scale={200} />);

describe("SplitBar", () => {
  it("names both parts for assistive tech and scales each segment", () => {
    renderBar();
    const bar = screen.getByRole("img", { name: LABEL });
    const [box, awards] = Array.from(bar.querySelectorAll("[data-segment]")) as HTMLElement[];
    expect(box?.style.width).toBe("20%");
    expect(awards?.style.width).toBe("30%");
  });

  it("shows both point counts on hover and hides them on pointer-leave", () => {
    renderBar();
    const bar = screen.getByRole("img", { name: LABEL });
    expect(screen.queryByText("Box office: 40 points")).not.toBeInTheDocument();

    fireEvent.mouseEnter(bar);
    expect(screen.getByText("Box office: 40 points")).toBeInTheDocument();
    expect(screen.getByText("Awards: 60 points")).toBeInTheDocument();

    fireEvent.mouseLeave(bar);
    expect(screen.queryByText("Box office: 40 points")).not.toBeInTheDocument();
  });

  it("dismisses on Escape anywhere, without moving the pointer", () => {
    renderBar();
    const bar = screen.getByRole("img", { name: LABEL });
    fireEvent.mouseEnter(bar);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Box office: 40 points")).not.toBeInTheDocument();
  });

  it("is reachable by keyboard", () => {
    renderBar();
    expect(screen.getByRole("img", { name: LABEL })).toHaveAttribute("tabindex", "0");
  });

  it("stays open when a click focuses the hovered bar", () => {
    renderBar();
    const bar = screen.getByRole("img", { name: LABEL });
    fireEvent.mouseEnter(bar);
    fireEvent.focus(bar);
    expect(screen.getByText("Box office: 40 points")).toBeInTheDocument();
  });

  it("never draws a negative segment", () => {
    render(<SplitBar boxOffice={-5} awards={30} scale={100} />);
    const [box] = Array.from(document.querySelectorAll("[data-segment]")) as HTMLElement[];
    expect(box?.style.width).toBe("0%");
  });
});

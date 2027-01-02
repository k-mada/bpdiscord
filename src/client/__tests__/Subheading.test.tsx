import { render } from "@testing-library/react";
import { Subheading } from "../components/Subheading";
import { SUBHEADINGS } from "../constants";

afterEach(() => {
  vi.restoreAllMocks();
});

const pick = (heading: string) => {
  const index = SUBHEADINGS.indexOf(heading);
  if (index < 0) throw new Error(`Fixture heading missing: ${heading}`);
  vi.spyOn(Math, "random").mockReturnValue(index / SUBHEADINGS.length);
};

describe("Subheading", () => {
  it("renders the picked heading in body type", () => {
    pick("Skill issue");
    const { container } = render(<Subheading />);

    const span = container.querySelector("span")!;
    expect(span).toHaveTextContent("Skill issue");
    expect(span).toHaveClass("type-body-sm");
  });

  it("renders the jar as a tilted glyph", () => {
    pick("🫙");
    const { container } = render(<Subheading />);

    expect(container.querySelector("span")).toHaveClass("jar-glyph", "rotate-12");
  });

  it("keeps its heading across re-renders", () => {
    pick("Skill issue");
    const { container, rerender } = render(<Subheading />);
    pick("🫙");

    rerender(<Subheading />);

    expect(container.querySelector("span")).toHaveTextContent("Skill issue");
  });
});

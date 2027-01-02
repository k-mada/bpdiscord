import { useState } from "react";
import { SUBHEADINGS } from "../constants";

const pickHeading = () =>
  SUBHEADINGS[Math.floor(Math.random() * SUBHEADINGS.length)] || "";

export const Subheading = () => {
  const [randomHeading] = useState(pickHeading);
  const jarSize =
    randomHeading === "🫙"
      ? "jar-glyph rotate-12 inline-block ml-1"
      : "type-body-sm";

  return (
    <span className={`text-letterboxd-text-secondary block mt-1 ${jarSize}`}>
      {randomHeading}
    </span>
  );
};

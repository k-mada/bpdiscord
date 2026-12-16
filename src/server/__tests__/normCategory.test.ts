import { describe, it, expect } from "vitest";

import { normCategory } from "../../shared/utilities";

describe("normCategory", () => {
  it.each([
    ["Best Motion Picture – Drama", "drama"],
    ["Best Picture", "picture"],
    ["Best Actress in a Motion Picture – Musical or Comedy", "actress in a musical or comedy"],
    ["Best Foreign Language Film", "foreign language"],
    ["Children's and Family Film", "childrens and family"],
    ["Best Young Actor/Actress", "young actor actress"],
    ["Best Motion\u00a0Picture  –  Drama", "drama"],
    ["Best Film", ""],
    ["Best Motion Picture", ""],
  ])("%s → %s", (input, expected) => {
    expect(normCategory(input)).toBe(expected);
  });
});

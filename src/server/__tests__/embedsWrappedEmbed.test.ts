import { embedPages } from "../embeds/pages";
import { wrappedEmbedPage } from "../embeds/wrappedEmbed";

describe("wrappedEmbedPage", () => {
  it("is registered", () => {
    expect(embedPages).toContain(wrappedEmbedPage);
  });

  it("gives the page its own title and the site logo", async () => {
    const meta = await wrappedEmbedPage.resolve({}, { origin: "https://example.test" });
    expect(meta).toMatchObject({
      title: "The Big Picture Discord Wrapped 2026",
      imageUrl: "https://example.test/logo512.png",
    });
  });
});

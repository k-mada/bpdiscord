import { EmbedPage, SITE_TITLE } from "./registry";

export const wrappedEmbedPage: EmbedPage = {
  path: "/wrapped-2026",
  async resolve(_params, { origin }) {
    return {
      title: `${SITE_TITLE} Wrapped 2026`,
      siteName: SITE_TITLE,
      description: "Our year in film: what the server watched, rated, rewatched and hated in 2026.",
      imageUrl: `${origin}/logo512.png`,
      imageWidth: 512,
      imageHeight: 512,
      card: "summary",
    };
  },
};

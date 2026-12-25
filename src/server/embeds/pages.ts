import { filmEmbedPage } from "./filmEmbed";
import type { EmbedPage } from "./registry";
import { wrappedEmbedPage } from "./wrappedEmbed";

/** Pages with their own link-preview card. Anything else gets the site defaults. */
export const embedPages: EmbedPage[] = [filmEmbedPage, wrappedEmbedPage];

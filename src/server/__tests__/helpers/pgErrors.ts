export const pgCode = (e: unknown): unknown =>
  (e as { code?: unknown })?.code ?? (e as { cause?: { code?: unknown } })?.cause?.code;

/** Resolves to the rejection, or null when the promise fulfils. */
export const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e
  );

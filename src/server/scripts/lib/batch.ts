import * as readline from "readline";
import { setTmdbTimeout } from "../../controllers/graphController";
import { runWithConcurrency } from "../../lib/tmdbBatch";

/** TMDB timeout for batch scripts; the site's request path keeps its shorter default. */
export const BATCH_TMDB_TIMEOUT_MS = 20_000;

const SPINNER_FRAMES = ["|", "/", "-", "\\"];

// Shown before the confirmation prompt so the user notices a .env pointing at
// prod when they meant staging. The password is stripped.
export function getDbHost(): string {
  const url = process.env.DATABASE_URL;
  if (!url) return "(DATABASE_URL not set)";
  try {
    const parsed = new URL(url);
    const port = parsed.port ? `:${parsed.port}` : "";
    // A shared pooler host serves every project in a region; the user names it.
    const user = parsed.username ? `${decodeURIComponent(parsed.username)}@` : "";
    return `${user}${parsed.hostname}${port}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

export function parsePosInt(raw: string | undefined, name: string): number {
  const n = Number.parseInt(raw ?? "", 10);
  if (!Number.isInteger(n) || n <= 0) {
    console.error(`--${name} must be a positive integer (got: ${raw})`);
    process.exit(1);
  }
  return n;
}

export async function confirm(message: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.error("\nNon-interactive shell — confirmation prompt requires a TTY. Aborting.");
    return false;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string>((resolve) => rl.question(message, resolve));
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

type ProgressLabels = {
  successLabel: string;
  remainingLabel: string;
  failureLabel: string;
};

let activeRenderer: LiveRenderer | null = null;

class LiveRenderer {
  private linesDrawn = 0;
  private spinIdx = 0;
  private currentLabel: string | null = null;
  private successCount = 0;
  private failureCount = 0;
  private remaining = 0;
  private interval: NodeJS.Timeout | null = null;
  private done = false;

  constructor(private readonly labels: ProgressLabels) {}

  start(initialRemaining: number): void {
    this.remaining = initialRemaining;
    this.draw();
    this.interval = setInterval(() => this.draw(), 100);
  }

  setCurrentLabel(label: string): void {
    this.currentLabel = label;
  }

  recordSuccess(): void {
    this.successCount++;
    this.remaining--;
  }

  recordFailure(): void {
    this.failureCount++;
    this.remaining--;
  }

  stop(): void {
    if (this.done) return;
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    this.done = true;
    this.draw();
    process.stdout.write("\n");
  }

  private draw(): void {
    const spin = this.done ? "[done]" : SPINNER_FRAMES[this.spinIdx++ % SPINNER_FRAMES.length];
    const label = this.done ? "Done" : (this.currentLabel ?? "...");
    const lines = [
      "-------------------------------------------------",
      `-- ${label} ${spin}`,
      "-------------------------------------------------",
      "",
      `${this.labels.successLabel}: ${this.successCount}`,
      `${this.labels.remainingLabel}: ${this.remaining}`,
      `${this.labels.failureLabel}: ${this.failureCount}`,
    ];
    if (this.linesDrawn > 0) process.stdout.write(`\x1b[${this.linesDrawn}A\x1b[J`);
    process.stdout.write(lines.join("\n") + "\n");
    this.linesDrawn = lines.length;
  }
}

type TrackedRun<T> = {
  concurrency: number;
  labels: ProgressLabels;
  describe: (item: T) => string;
  run: (item: T) => Promise<void>;
  onError: (item: T, err: unknown) => void;
};

/** Runs `run` over `items` under a live progress display; a throw counts as a failure. */
export async function runTracked<T>(items: T[], opts: TrackedRun<T>): Promise<void> {
  if (items.length === 0) return;
  const renderer = new LiveRenderer(opts.labels);
  activeRenderer = renderer;
  renderer.start(items.length);
  try {
    await runWithConcurrency(items, opts.concurrency, async (item) => {
      renderer.setCurrentLabel(opts.describe(item));
      try {
        await opts.run(item);
        renderer.recordSuccess();
      } catch (err) {
        opts.onError(item, err);
        renderer.recordFailure();
      }
    });
  } finally {
    activeRenderer = null;
    renderer.stop();
  }
}

/**
 * On SIGINT or SIGTERM: stops the progress display first, so `flush` output is
 * not erased by a redraw, then runs `flush` and exits 130.
 */
export function onInterrupt(flush: () => void): void {
  const handler = (): void => {
    activeRenderer?.stop();
    flush();
    process.exit(130);
  };
  process.on("SIGINT", handler);
  process.on("SIGTERM", handler);
}

/**
 * Entry point for a batch CLI. Unless `tmdb` is false, it requires
 * TMDB_READ_API_TOKEN and gives TMDB calls the batch timeout. A fatal error
 * prints message and stack only: util.inspect of an AxiosError prints its Bearer token.
 */
export function runBatchScript(main: () => Promise<void>, { tmdb = true }: { tmdb?: boolean } = {}): void {
  if (tmdb) {
    if (!process.env.TMDB_READ_API_TOKEN) {
      console.error("TMDB_READ_API_TOKEN is required");
      process.exit(1);
    }
    setTmdbTimeout(BATCH_TMDB_TIMEOUT_MS);
  }
  main().catch((err: unknown) => {
    if (err instanceof Error) console.error("Fatal:", err.stack ?? err.message);
    else console.error("Fatal:", String(err));
    process.exit(1);
  });
}

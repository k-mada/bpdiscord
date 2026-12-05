import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MflNewAdminPanel from "../components/MflNew/MflNewAdminPanel";
import { useMflvJob } from "../hooks/useMflvJob";
import { useAuth } from "../contexts/AuthContext";
import { apiService } from "../services/api";
import type { MflvJob, MflvJobKind } from "../types";

vi.mock("../hooks/useMflvJob");
vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../services/api", () => ({
  apiService: { getLatestMflvJobs: vi.fn() },
}));

const makeJob = (over: Partial<MflvJob> = {}): MflvJob => ({
  id: "job-1",
  kind: "vulture_snapshot",
  trigger: "admin",
  status: "running",
  startedAt: "2026-12-04T12:00:00.000Z",
  finishedAt: null,
  startedBy: "u1",
  phase: null,
  progress: {},
  errors: [],
  logTail: "",
  updatedAt: "2026-12-04T12:00:00.000Z",
  ...over,
});

type HookState = ReturnType<typeof useMflvJob>;
const hookState = (over: Partial<HookState> = {}): HookState => ({
  job: null,
  error: null,
  isTriggering: false,
  isCancelling: false,
  trigger: vi.fn().mockResolvedValue(undefined),
  adopt: vi.fn().mockResolvedValue(undefined),
  cancel: vi.fn().mockResolvedValue(undefined),
  ...over,
});

function mockHook(state: HookState) {
  vi.mocked(useMflvJob).mockReturnValue(state);
}

function mockLatest(latest: Partial<Record<MflvJobKind, MflvJob | null>> = {}) {
  vi.mocked(apiService.getLatestMflvJobs).mockResolvedValue({
    data: { vulture_snapshot: null, vulture_wayback: null, ...latest },
  });
}

const asRole = (role: string | null) =>
  vi.mocked(useAuth).mockReturnValue({
    token: "t",
    user: role ? { role } : null,
  } as never);

describe("MflNewAdminPanel", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    asRole("admin");
    mockHook(hookState());
    mockLatest();
  });

  it("is hidden for non-admins", () => {
    asRole("member");
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(screen.queryByText("Ingest")).not.toBeInTheDocument();
    expect(apiService.getLatestMflvJobs).not.toHaveBeenCalled();
  });

  it('shows "Last run: never" for a kind with no job', async () => {
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(await screen.findAllByText("Last run: never")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Ingest" })).toBeInTheDocument();
  });

  it("shows the latest job's status and relative time", async () => {
    mockLatest({
      vulture_snapshot: makeJob({
        status: "completed",
        finishedAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
      }),
    });
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(
      await screen.findByText("Last run: completed · 3 hours ago"),
    ).toBeInTheDocument();
  });

  it("lists a finished job's errors", async () => {
    mockLatest({
      vulture_wayback: makeJob({
        kind: "vulture_wayback",
        status: "failed",
        finishedAt: "2026-12-04T12:05:00.000Z",
        errors: [
          {
            phase: "fetch",
            item: "x",
            error: "boom",
            at: "2026-12-04T12:01:00Z",
          },
        ],
      }),
    });
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(await screen.findByText(/boom/)).toBeInTheDocument();
  });

  it("clicking Capture triggers vulture_snapshot and disables both buttons while running", async () => {
    const trigger = vi.fn().mockResolvedValue(undefined);
    mockHook(hookState({ trigger }));
    const { rerender } = render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Capture Vulture snapshot" }),
    );
    expect(trigger).toHaveBeenCalledWith("vulture_snapshot");

    mockHook(hookState({ job: makeJob() }));
    rerender(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: "Capture Vulture snapshot" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Import Wayback snapshots" }),
    ).toBeDisabled();
  });

  it("refetches standings when the job completes", async () => {
    const onCompleted = vi.fn();
    mockHook(hookState({ job: makeJob() }));
    const { rerender } = render(<MflNewAdminPanel onCompleted={onCompleted} />);
    await waitFor(() =>
      expect(apiService.getLatestMflvJobs).toHaveBeenCalled(),
    );
    expect(onCompleted).not.toHaveBeenCalled();

    mockHook(
      hookState({
        job: makeJob({
          status: "completed",
          finishedAt: new Date().toISOString(),
        }),
      }),
    );
    rerender(<MflNewAdminPanel onCompleted={onCompleted} />);
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
  });

  it("does not refetch for a job that was already completed on mount", async () => {
    const onCompleted = vi.fn();
    mockHook(
      hookState({
        job: makeJob({
          status: "completed",
          finishedAt: new Date().toISOString(),
        }),
      }),
    );
    render(<MflNewAdminPanel onCompleted={onCompleted} />);
    await screen.findByRole("heading", { name: "Ingest" });
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it("adopts a scheduled job that is already running and disables the buttons", async () => {
    const adopt = vi.fn().mockResolvedValue(undefined);
    const scheduled = makeJob({
      trigger: "schedule",
      startedBy: null,
    });
    mockHook(hookState({ adopt }));
    mockLatest({ vulture_snapshot: scheduled });
    const { rerender } = render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await waitFor(() => expect(adopt).toHaveBeenCalledWith("job-1"));

    mockHook(hookState({ adopt, job: scheduled }));
    rerender(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: "Capture Vulture snapshot" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Import Wayback snapshots" }),
    ).toBeDisabled();
  });

  it("refetches standings when an adopted scheduled job completes", async () => {
    const onCompleted = vi.fn();
    const scheduled = makeJob({ trigger: "schedule" });
    mockHook(hookState({ job: scheduled }));
    const { rerender } = render(<MflNewAdminPanel onCompleted={onCompleted} />);
    mockHook(
      hookState({
        job: makeJob({
          status: "completed",
          finishedAt: new Date().toISOString(),
        }),
      }),
    );
    rerender(<MflNewAdminPanel onCompleted={onCompleted} />);
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
  });

  it("shows snapshot counters and cancels the running job", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    mockHook(
      hookState({
        cancel,
        job: makeJob({
          phase: "store",
          progress: { store: { stored: 4, duplicates: 0, players: 19 } },
        }),
      }),
    );
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await screen.findByText("Last run: never");
    expect(screen.getByText("stored").nextElementSibling).toHaveTextContent("4");
    expect(screen.getByText("players").nextElementSibling).toHaveTextContent("19");
    expect(screen.getByText("duplicates").nextElementSibling).toHaveTextContent("0");
    expect(screen.queryByText("skipped")).not.toBeInTheDocument();
    expect(screen.getByText("store")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel job" }));
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("shows an adopted job of the other kind on its own row", async () => {
    mockHook(
      hookState({
        job: makeJob({
          kind: "vulture_wayback",
          status: "completed",
          finishedAt: new Date().toISOString(),
        }),
      }),
    );
    mockLatest({ vulture_snapshot: null });
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    const rows = await screen.findAllByRole("status");
    expect(rows[0]).toHaveTextContent("Last run: never");
    expect(rows[1]).toHaveTextContent("Last run: completed");
  });

  it('shows "Last run: unavailable" when loading the latest jobs fails', async () => {
    vi.mocked(apiService.getLatestMflvJobs).mockRejectedValue(new Error("x"));
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(await screen.findAllByText("Last run: unavailable")).toHaveLength(2);
  });
});

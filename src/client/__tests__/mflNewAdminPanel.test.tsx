import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MflNewAdminPanel from "../components/MflNew/MflNewAdminPanel";
import { useMflvJob } from "../hooks/useMflvJob";
import { useAuth } from "../contexts/AuthContext";
import { apiService } from "../services/api";
import type { MFLNewBoxOfficeFlags, MflvJob, MflvJobKind } from "../types";

vi.mock("../hooks/useMflvJob");
vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../services/api", () => ({
  apiService: {
    getLatestMflvJobs: vi.fn(),
    getMflNewUnmappedTitles: vi.fn(),
    getMflNewBoxOfficeFlags: vi.fn(),
  },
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

let hookStates: Partial<Record<MflvJobKind, HookState>> = {};
let idle: HookState;

function mockHook(state: HookState, kind: MflvJobKind = "vulture_snapshot") {
  hookStates[kind] = state;
  vi.mocked(useMflvJob).mockImplementation((k) => hookStates[k] ?? idle);
}

function mockLatest(latest: Partial<Record<MflvJobKind, MflvJob | null>> = {}) {
  vi.mocked(apiService.getLatestMflvJobs).mockResolvedValue({
    data: { vulture_snapshot: null, box_office: null, ...latest },
  });
}

const BOX_OFFICE_HINT =
  "Fix in Studio: set bom_title, or add a mflv_box_office_overrides row.";

const section = (name: string) => screen.getByRole("region", { name });

function mockUnmapped(titles: string[]) {
  vi.mocked(apiService.getMflNewUnmappedTitles).mockResolvedValue({ data: titles });
}

function mockFlags(flags: Partial<MFLNewBoxOfficeFlags> = {}) {
  vi.mocked(apiService.getMflNewBoxOfficeFlags).mockResolvedValue({
    data: { unmatched: [], overshoot: [], ...flags },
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
    hookStates = {};
    idle = hookState();
    asRole("admin");
    mockHook(hookState());
    mockLatest();
    mockUnmapped([]);
    mockFlags();
  });

  it("is hidden for non-admins", () => {
    asRole("member");
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(screen.queryByText("Ingest")).not.toBeInTheDocument();
    expect(apiService.getLatestMflvJobs).not.toHaveBeenCalled();
  });

  it('shows "Last run: never" when no job has run', async () => {
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(await screen.findAllByText("Last run: never")).toHaveLength(2);
    expect(screen.queryByText(/wayback/i)).not.toBeInTheDocument();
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
      await screen.findByText("Last run: Completed · 3 hours ago"),
    ).toBeInTheDocument();
  });

  it("lists a finished job's errors", async () => {
    mockLatest({
      vulture_snapshot: makeJob({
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

  it("clicking Capture triggers vulture_snapshot and disables the button while running", async () => {
    const trigger = vi.fn().mockResolvedValue(undefined);
    mockHook(hookState({ trigger }));
    const { rerender } = render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Capture Vulture snapshot" }),
    );
    expect(trigger).toHaveBeenCalledTimes(1);

    mockHook(hookState({ job: makeJob() }));
    rerender(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: "Capture Vulture snapshot" }),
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

  it("adopts a scheduled job that is already running and disables the button", async () => {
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
    await waitFor(() =>
      expect(apiService.getLatestMflvJobs).toHaveBeenCalled(),
    );
    expect(screen.getByText("stored").nextElementSibling).toHaveTextContent("4");
    expect(screen.getByText("players").nextElementSibling).toHaveTextContent("19");
    expect(screen.getByText("duplicates").nextElementSibling).toHaveTextContent("0");
    expect(screen.queryByText("skipped")).not.toBeInTheDocument();
    expect(screen.getByText("store")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel job" }));
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('shows "Last run: unavailable" when loading the latest jobs fails', async () => {
    vi.mocked(apiService.getLatestMflvJobs).mockRejectedValue(new Error("x"));
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(await screen.findAllByText("Last run: unavailable")).toHaveLength(2);
  });

  it("lists Vulture titles with no MFLFilms match", async () => {
    mockUnmapped(["NAZA", "Terrestrial"]);
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(
      await screen.findByText(
        "2 Vulture titles have no MFLFilms match: NAZA, Terrestrial",
      ),
    ).toBeInTheDocument();
  });

  it("lists released films with no box office", async () => {
    mockFlags({ unmatched: ["A", "B"] });
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(
      await screen.findByText("2 released films have no box office: A, B"),
    ).toBeInTheDocument();
    expect(screen.getByText(BOX_OFFICE_HINT)).toBeInTheDocument();
  });

  it("lists films whose box office exceeds official", async () => {
    mockFlags({ overshoot: [{ title: "Primetime", official: 55, boxOffice: 57 }] });
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    expect(
      await screen.findByText("Primetime: box office 57 > official 55"),
    ).toBeInTheDocument();
    expect(screen.getByText(BOX_OFFICE_HINT)).toBeInTheDocument();
  });

  it("says nothing about box office when there are no flags", async () => {
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await waitFor(() => expect(apiService.getMflNewBoxOfficeFlags).toHaveBeenCalled());
    expect(screen.queryByText(/have no box office|> official/)).not.toBeInTheDocument();
    expect(screen.queryByText(BOX_OFFICE_HINT)).not.toBeInTheDocument();
  });

  it("says nothing about unmapped titles when every title matches", async () => {
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await waitFor(() =>
      expect(apiService.getMflNewUnmappedTitles).toHaveBeenCalled(),
    );
    expect(screen.queryByText(/no MFLFilms match/)).not.toBeInTheDocument();
  });

  it("reloads unmapped titles after a job finishes", async () => {
    mockHook(hookState({ job: makeJob() }));
    const { rerender } = render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await waitFor(() =>
      expect(apiService.getMflNewUnmappedTitles).toHaveBeenCalledTimes(1),
    );

    mockUnmapped(["NAZA"]);
    mockHook(hookState({ job: makeJob({ status: "completed" }) }));
    rerender(<MflNewAdminPanel onCompleted={vi.fn()} />);

    expect(
      await screen.findByText("1 Vulture title has no MFLFilms match: NAZA"),
    ).toBeInTheDocument();
  });

  it("Fetch box office triggers box_office", async () => {
    const trigger = vi.fn().mockResolvedValue(undefined);
    mockHook(hookState({ trigger }), "box_office");
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);

    await userEvent.click(await screen.findByRole("button", { name: "Fetch box office" }));

    expect(trigger).toHaveBeenCalledTimes(1);
    expect(useMflvJob).toHaveBeenCalledWith("box_office");
  });

  it("shows a last-run line per kind", async () => {
    mockLatest({
      box_office: makeJob({
        kind: "box_office",
        status: "completed",
        finishedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
      }),
    });
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);

    expect(
      await within(section("Box office")).findByText("Last run: Completed · 2 hours ago"),
    ).toBeInTheDocument();
    expect(within(section("Vulture snapshot")).getByText("Last run: never")).toBeInTheDocument();
  });

  it("a running box_office job leaves the snapshot button enabled and shows its counters", async () => {
    mockHook(
      hookState({
        job: makeJob({
          kind: "box_office",
          phase: "box_office",
          progress: { box_office: { pages: 12, unchanged: 3, rows: 140 } },
        }),
      }),
      "box_office",
    );
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);

    const box = section("Box office");
    expect(within(box).getByRole("button", { name: "Fetch box office" })).toBeDisabled();
    expect(within(box).getByText("pages").nextElementSibling).toHaveTextContent("12");
    expect(within(box).getByText("rows").nextElementSibling).toHaveTextContent("140");
    expect(
      screen.getByRole("button", { name: "Capture Vulture snapshot" }),
    ).toBeEnabled();
  });

  it("shows counters before the worker sets a phase", async () => {
    mockHook(hookState({ job: makeJob({ progress: { store: { stored: 40 } } }) }));
    render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await waitFor(() => expect(apiService.getLatestMflvJobs).toHaveBeenCalled());

    expect(screen.getByText("stored").nextElementSibling).toHaveTextContent("40");
  });

  it("keeps a loaded never-run kind as never when a reload fails", async () => {
    mockHook(hookState({ job: makeJob() }));
    const { rerender } = render(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await within(section("Box office")).findByText("Last run: never");

    vi.mocked(apiService.getLatestMflvJobs).mockRejectedValue(new Error("x"));
    mockHook(hookState({ job: makeJob({ status: "completed" }) }));
    rerender(<MflNewAdminPanel onCompleted={vi.fn()} />);
    await waitFor(() => expect(apiService.getLatestMflvJobs).toHaveBeenCalledTimes(2));

    expect(within(section("Box office")).getByText("Last run: never")).toBeInTheDocument();
  });
});

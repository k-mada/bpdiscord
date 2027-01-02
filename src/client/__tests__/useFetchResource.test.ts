import { act, renderHook, waitFor } from "@testing-library/react";
import {
  useFetchResource,
  type FetchResourceOptions,
} from "../hooks/useFetchResource";
import { ApiError } from "../lib/apiError";
import { describeFetchHookLifecycle } from "./helpers/hookTestFactory";
import type { ApiResponse } from "../../shared/types";

const fetchFn = vi.fn<(key: string, signal: AbortSignal) => Promise<ApiResponse<string[]>>>();

const render = (
  initialKey: string | null,
  options: FetchResourceOptions = { failed: "Failed" },
) =>
  renderHook(
    ({ key }) => useFetchResource(key, (signal) => fetchFn(key!, signal), options),
    { initialProps: { key: initialKey } },
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useFetchResource", () => {
  describeFetchHookLifecycle({
    name: "useFetchResource",
    useHook: () => useFetchResource("k", (signal) => fetchFn("k", signal), { failed: "Failed" }),
    dataField: "data",
    mockFetchFn: fetchFn,
    mockData: ["a", "b"],
    wrapResponse: (data) => ({ data }),
    expectedError: "Failed",
    emptyValue: null,
  });

  it("skips the request for a null key", () => {
    const { result } = render(null);

    expect(result.current).toMatchObject({ data: null, loading: false, error: null });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("reports notFound without a request when not valid", () => {
    const { result } = render("k", { failed: "Failed", notFound: "Gone", valid: false });

    expect(result.current).toMatchObject({ data: null, loading: false, error: "Gone" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("reports notFound on a 404 and failed otherwise", async () => {
    fetchFn.mockRejectedValueOnce(new ApiError("nope", 404));
    const { result, rerender } = render("a", { failed: "Failed", notFound: "Gone" });
    await waitFor(() => expect(result.current.error).toBe("Gone"));
    expect(result.current.notFound).toBe(true);

    fetchFn.mockRejectedValueOnce(new ApiError("boom", 500));
    rerender({ key: "b" });
    await waitFor(() => expect(result.current.error).toBe("Failed"));
    expect(result.current.notFound).toBe(false);
  });

  it("clears a failure when a refetch of the same key starts", async () => {
    fetchFn
      .mockRejectedValueOnce(new ApiError("boom", 500))
      .mockReturnValueOnce(new Promise(() => {}));
    const { result } = render("k");
    await waitFor(() => expect(result.current.error).toBe("Failed"));

    act(() => result.current.refetch());

    expect(result.current).toMatchObject({ error: null, loading: true });
  });

  it("builds the failed message from the error when given a function", async () => {
    fetchFn.mockRejectedValue(new Error("boom"));
    const { result } = render("k", { failed: (e) => (e as Error).message });

    await waitFor(() => expect(result.current.error).toBe("boom"));
  });

  it("treats a 2xx without data as failed when data is required", async () => {
    fetchFn.mockResolvedValue({ error: "db down" });
    const { result } = render("k", { failed: "Failed", requireData: true });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe("Failed");
  });

  it("aborts the previous key's request and never shows its data", async () => {
    fetchFn.mockResolvedValueOnce({ data: ["a"] }).mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = render("a");
    await waitFor(() => expect(result.current.data).toEqual(["a"]));
    const firstSignal = fetchFn.mock.calls[0]![1];

    rerender({ key: "b" });

    expect(result.current).toMatchObject({ data: null, loading: true, error: null });
    expect(firstSignal.aborted).toBe(true);
  });

  it("keeps the previous key's data while the next loads when asked", async () => {
    let resolveB!: (value: ApiResponse<string[]>) => void;
    fetchFn
      .mockResolvedValueOnce({ data: ["a"] })
      .mockReturnValueOnce(new Promise((resolve) => (resolveB = resolve)));
    const { result, rerender } = render("a", { failed: "Failed", keepPrevious: true });
    await waitFor(() => expect(result.current.data).toEqual(["a"]));

    rerender({ key: "b" });
    expect(result.current).toMatchObject({ data: ["a"], loading: true });

    await act(async () => resolveB({ data: ["b"] }));
    expect(result.current).toMatchObject({ data: ["b"], loading: false });
  });
});

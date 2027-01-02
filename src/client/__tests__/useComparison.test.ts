import { useComparison } from "../hooks/useComparison";
import { apiService } from "../services/api";
import { describeFetchHookLifecycle } from "./helpers/hookTestFactory";

vi.mock("../services/api", () => ({
  apiService: {
    getFilmUsers: vi.fn(),
  },
}));

const mockUsernames = [
  { username: "alice", displayName: "Alice" },
  { username: "bob", displayName: "Bob" },
  { username: "charlie" },
];

describe("useComparison", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describeFetchHookLifecycle({
    name: "useComparison",
    useHook: () => useComparison(),
    dataField: "usernames",
    mockFetchFn: vi.mocked(apiService.getFilmUsers),
    mockData: mockUsernames,
    wrapResponse: (data) => ({ data }),
    expectedError: "Failed to load users",
  });
});

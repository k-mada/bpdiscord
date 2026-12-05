import mflNewRoutes from "../routes/mflNewRoutes";
import { routeStacks } from "./helpers/routerStack";

describe("mflNewRoutes wiring", () => {
  const routes = routeStacks(mflNewRoutes);

  it("exposes exactly the routes it means to", () => {
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      "GET /standings",
    ]);
  });

  it("GET /standings carries no auth middleware", () => {
    const route = routes.find(
      (r) => r.method === "GET" && r.path === "/standings",
    )!;

    expect(route.middleware).not.toContain("authenticateToken");
    expect(route.middleware).not.toContain("authorizeAdmin");
  });
});

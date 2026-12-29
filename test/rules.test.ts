import { expect, it } from "vitest";
import { choose, safeUrl } from "../src/repo.js";
import type { DB, Repo } from "../src/state.js";

it("orders once, manual, lock, closest parent and default without mutating locks", () => {
  const db = {
    default: "1",
    dirs: { "/a": "2", "/a/b": "3" },
    accounts: ["1", "2", "3", "4", "5", "6"].map((id) => ({ id })),
  } as DB;
  const r = { manual: "5", original: "4" } as Repo;
  expect(choose(db, r, "/a/b/c", "6")?.a.id).toBe("6");
  expect(choose(db, r, "/a/b/c")?.a.id).toBe("5");
  delete r.manual;
  expect(choose(db, r, "/a/b/c")?.a.id).toBe("4");
  delete r.original;
  expect(choose(db, r, "/a/b/c")?.a.id).toBe("3");
  expect(choose(db, r, "/a/b2")?.a.id).toBe("2");
  expect(choose(db, r, "/ab")?.a.id).toBe("1");
  delete db.default;
  expect(choose(db, r, "/ab")).toBeUndefined();
});
it.each([
  "https://user@github.com/org/repo",
  "https://github.com@example.org/org/repo",
  "http://github.com/org/repo",
  "ssh://git@github.com:2222/org/repo",
  "https://github.com/org/repo?key=x",
])("rejects unsupported remote %s", (url) => expect(safeUrl(url)).toBe(""));

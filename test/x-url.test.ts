import assert from "node:assert/strict";
import { test } from "node:test";
import { xUrl } from "../lib/config.ts";

test("X_URL takes a link or a handle; anything else hides the button", () => {
  for (const s of ["https://x.com/abc_1", "x.com/abc_1/", "https://twitter.com/abc_1?s=21", "@abc_1", " abc_1 "]) assert.equal(xUrl(s), "https://x.com/abc_1");
  for (const s of ["", "https://evil.com/abc", "javascript:alert(1)", "https://x.com/"]) assert.equal(xUrl(s), null);
});

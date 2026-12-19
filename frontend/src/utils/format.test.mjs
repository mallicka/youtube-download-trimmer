import assert from "node:assert/strict";
import test from "node:test";
import { formatTimecode, parseTimecode } from "./format.ts";

test("timecodes preserve frame-level precision through edits", () => {
  for (const seconds of [0, 0.067, 59.999, 60, 3601.25]) {
    assert.equal(parseTimecode(formatTimecode(seconds)), seconds);
  }
  assert.equal(formatTimecode(59.9999), "01:00.000");
  assert.equal(parseTimecode("1:02:03.125"), 3723.125);
});

test("invalid timestamps do not silently change trim points", () => {
  for (const input of ["", ":", "1:", "0:60", "1:60:02", "2e3", "-1", "1.1:20"]) {
    assert.equal(parseTimecode(input), null);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeTypeAhead,
  resolveTypeAheadStep,
  findGridArrowTarget,
  type TypeAheadCandidate,
} from "../src/lib/typeAhead.ts";
import {
  rewritePathPrefix,
  computeRangeSelection,
} from "../src/lib/pathSelection.ts";

function makeCandidates(names: string[]): TypeAheadCandidate[] {
  return names.map((name, i) => ({
    path: `D:\\Photos\\${name}`,
    name,
    normName: normalizeTypeAhead(name),
    rowIndex: Math.floor(i / 4),
    itemIndex: i,
  }));
}

test("normalizeTypeAhead strips Vietnamese diacritics and lowercases", () => {
  assert.equal(normalizeTypeAhead("Ảnh Đà Lạt 2026.jpg"), "anh da lat 2026.jpg");
  assert.equal(normalizeTypeAhead("Đồi Chè"), "doi che");
});

test("resolveTypeAheadStep cycles smoothly on key-hold repeat without accumulating", () => {
  const cands = makeCandidates(["a_01.jpg", "aa_02.jpg", "ab_03.jpg", "b_01.jpg"]);
  const step1 = resolveTypeAheadStep(cands, "", "a", null, false, false);
  assert.equal(step1.match?.name, "a_01.jpg");

  // Holding 'a' repeatedly cycles forward through all a* items and wraps cleanly
  const step2 = resolveTypeAheadStep(cands, step1.nextBuffer, "a", step1.match!.path, true, step1.nextCycling);
  assert.equal(step2.match?.name, "aa_02.jpg");
  assert.equal(step2.nextBuffer, "a");
  assert.equal(step2.nextCycling, true);

  const step3 = resolveTypeAheadStep(cands, step2.nextBuffer, "a", step2.match!.path, true, step2.nextCycling);
  assert.equal(step3.match?.name, "ab_03.jpg");

  const step4 = resolveTypeAheadStep(cands, step3.nextBuffer, "a", step3.match!.path, true, step3.nextCycling);
  assert.equal(step4.match?.name, "a_01.jpg");
});

test("resolveTypeAheadStep avoids aa <-> ab bounce when tapping same letter", () => {
  const cands = makeCandidates(["aa_01.jpg", "ab_01.jpg", "ac_01.jpg"]);
  const s1 = resolveTypeAheadStep(cands, "", "a", null, false, false);
  assert.equal(s1.match?.name, "aa_01.jpg");

  const s2 = resolveTypeAheadStep(cands, s1.nextBuffer, "a", s1.match!.path, false, s1.nextCycling);
  assert.equal(s2.match?.name, "ab_01.jpg");

  const s3 = resolveTypeAheadStep(cands, s2.nextBuffer, "a", s2.match!.path, false, s2.nextCycling);
  assert.equal(s3.match?.name, "ac_01.jpg");
});

test("resolveTypeAheadStep supports multi-char prefix and instant fallback", () => {
  const cands = makeCandidates(["alpha.jpg", "beach.jpg", "da lat.jpg", "dog.jpg"]);
  const s1 = resolveTypeAheadStep(cands, "", "d", null);
  assert.equal(s1.match?.name, "da lat.jpg");
  const s2 = resolveTypeAheadStep(cands, s1.nextBuffer, "o", s1.match!.path);
  assert.equal(s2.match?.name, "dog.jpg");
  // Typing 'b' doesn't match 'dob', so it immediately jumps to 'beach.jpg'
  const s3 = resolveTypeAheadStep(cands, s2.nextBuffer, "b", s2.match!.path);
  assert.equal(s3.match?.name, "beach.jpg");
});

test("findGridArrowTarget navigates ragged rows and clamps column index", () => {
  const rows = [
    {
      kind: "mediaRow" as const,
      key: "r0",
      items: [
        { item: { path: "D:\\a.jpg" } as never, index: 0 },
        { item: { path: "D:\\b.jpg" } as never, index: 1 },
        { item: { path: "D:\\c.jpg" } as never, index: 2 },
      ],
    },
    {
      kind: "mediaRow" as const,
      key: "r1",
      items: [{ item: { path: "D:\\d.jpg" } as never, index: 3 }],
    },
  ];
  // From col 2 in row 0 -> ArrowDown clamps to col 0 in ragged row 1
  assert.equal(findGridArrowTarget(rows, "D:\\c.jpg", "ArrowDown")?.path, "D:\\d.jpg");
  // ArrowRight wraps from end of row 0 to start of row 1
  assert.equal(findGridArrowTarget(rows, "D:\\c.jpg", "ArrowRight")?.path, "D:\\d.jpg");
  // ArrowLeft wraps back from start of row 1 to end of row 0
  assert.equal(findGridArrowTarget(rows, "D:\\d.jpg", "ArrowLeft")?.path, "D:\\c.jpg");
});

test("rewritePathPrefix rewrites exact and nested paths without corrupting siblings", () => {
  const oldClean = "D:\\Photo";
  const oldLower = oldClean.toLowerCase();
  const newClean = "D:\\Holiday";

  assert.equal(rewritePathPrefix("D:\\Photo", oldClean, oldLower, newClean), "D:\\Holiday");
  assert.equal(rewritePathPrefix("d:\\photo\\", oldClean, oldLower, newClean), "D:\\Holiday");
  assert.equal(
    rewritePathPrefix("D:\\Photo\\Day1\\a.jpg", oldClean, oldLower, newClean),
    "D:\\Holiday\\Day1\\a.jpg",
  );
  // Sibling folder with shared prefix must remain untouched
  assert.equal(
    rewritePathPrefix("D:\\Photos\\a.jpg", oldClean, oldLower, newClean),
    "D:\\Photos\\a.jpg",
  );
});

test("computeRangeSelection extends and shrinks cleanly while preserving anchorPath", () => {
  const ordered = ["p0", "p1", "p2", "p3", "p4"];
  // Anchor at p1, Shift+Right to p3 -> selects p1, p2, p3
  const r1 = computeRangeSelection(ordered, "p1", "p3", new Set(["p1"]));
  assert.ok(r1);
  assert.deepEqual([...r1.selectedPaths], ["p1", "p2", "p3"]);
  assert.equal(r1.anchorPath, "p1");
  assert.equal(r1.focusPath, "p3");

  // Reverse Shift+Left back to p2 -> shrinks to p1, p2 (drops p3)
  const r2 = computeRangeSelection(ordered, r1.anchorPath, "p2", r1.selectedPaths);
  assert.ok(r2);
  assert.deepEqual([...r2.selectedPaths], ["p1", "p2"]);
  assert.equal(r2.anchorPath, "p1");
  assert.equal(r2.focusPath, "p2");

  // Cross anchor to p0 -> selects p0, p1
  const r3 = computeRangeSelection(ordered, r2.anchorPath, "p0", r2.selectedPaths);
  assert.ok(r3);
  assert.deepEqual([...r3.selectedPaths], ["p0", "p1"]);
  assert.equal(r3.anchorPath, "p1");
  assert.equal(r3.focusPath, "p0");
});

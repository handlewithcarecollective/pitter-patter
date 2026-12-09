import { expect, test } from "@playwright/test";

import {
  aimPointerAt,
  animations,
  findBlock,
  openEditor,
  pressHandle,
  recordAnimations,
  resizeHandleCenter,
  settle,
  startDragOnHandle,
  type BlockSpec,
} from "./helpers.ts";
import { h, p, row } from "./nodes.ts";

/**
 * Layout animations: when a drag rewrites the document, the blocks it moves slide from where they
 * were to where they now are, instead of jumping.
 *
 * The animations are over before a move settles, so each test records them frame by frame while
 * the move happens.
 */

const six = () => [h("Header"), p("P1"), p("P2"), p("P3"), p("P4"), p("P5")];

const T = (text: string): BlockSpec => ({ type: "paragraph", text });

test("a reorder slides the blocks it displaces, and only those", async ({ page }) => {
  await openEditor(page, six());
  const session = await startDragOnHandle(page, T("P4"));

  const p2 = await findBlock(page, T("P2"));
  const recorded = await recordAnimations(page, [T("P3"), T("P1")]);
  await aimPointerAt(page, session, { x: session.pointer.x, y: p2.bottom - 3 });
  const [p3Animations, p1Animations] = await recorded();

  expect(p3Animations).toEqual(["translate"]);
  expect(p1Animations).toEqual([]);
});

test("releasing mid-animation finishes the animations", async ({ page }) => {
  await openEditor(page, six());
  const session = await startDragOnHandle(page, T("P4"));

  // Move without settling, and let go as soon as the displaced block starts sliding: the drop is
  // measured on pointerup, so the blocks have to be in their final places by then
  const p2 = await findBlock(page, T("P2"));
  await page.mouse.move(session.pointer.x, p2.bottom - 3);
  await page.waitForFunction(
    () => window.__shuffle.animations({ type: "paragraph", text: "P3" }).includes("translate"),
    null,
    { polling: "raf" },
  );
  await page.mouse.up();

  expect(await animations(page, T("P3"))).toEqual([]);
  expect(await animations(page, T("P4"))).toEqual([]);
});

test("a row's children ride along with the row instead of sliding twice", async ({ page }) => {
  await openEditor(page, [h("Header"), p("P1"), row(p("A"), p("B")), p("P2")]);
  const session = await startDragOnHandle(page, T("P1"));

  const p2 = await findBlock(page, T("P2"));
  const recorded = await recordAnimations(page, [{ type: "row" }, T("A"), T("B")]);
  await aimPointerAt(page, session, { x: session.pointer.x, y: p2.bottom - 3 });
  const [rowAnimations, aAnimations, bAnimations] = await recorded();

  expect(rowAnimations).toEqual(["translate"]);
  expect(aAnimations).toEqual([]);
  expect(bAnimations).toEqual([]);
});

test("resizing a block animates its width", async ({ page }) => {
  await openEditor(page, [h("Header"), p("Para"), p("Tail")]);
  // Pressing a block's drag handle without moving selects it, which shows its resize handles
  await pressHandle(page, T("Para"));
  await page.mouse.up();
  await settle(page);

  const handle = await resizeHandleCenter(page, "end");
  if (!handle) throw new Error("Selecting the block did not show its resize handles");
  const before = await findBlock(page, T("Para"));

  const recorded = await recordAnimations(page, [T("Para")]);
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  for (let dx = 8; dx <= 160; dx += 8) {
    await page.mouse.move(handle.x + dx, handle.y);
    await page.waitForTimeout(16);
  }
  await settle(page);
  const [paraAnimations] = await recorded();
  await page.mouse.up();
  await settle(page);

  const after = await findBlock(page, T("Para"));
  expect(after.end).toBeGreaterThan(before.end!);
  expect(paraAnimations).toContain("width");
  // The left edge stays put, so nothing slides
  expect(paraAnimations).not.toContain("translate");
});

import { reactKeys } from "@handlewithcare/react-prosemirror";
import { Node } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";

const DEFAULT_DURATION = 150;
const DEFAULT_EASING = "cubic-bezier(0.7, 0, 0.3, 1)";

/** Position changes smaller than this (in px) are not animated. */
const POSITION_TOLERANCE = 0.5;

/**
 * Width changes smaller than this (in px) are not animated, so that
 * subpixel layout differences don't start animations on every block.
 */
const SIZE_TOLERANCE = 1;

interface LayoutAnimatorOptions {
  duration?: number;
  easing?: string;
}

/**
 * The visual offset and width animation state that a measured block passes
 * down to its descendants while walking the document.
 */
interface AncestorFrame {
  /** How far the nearest measured ancestor is visually displaced at the start of the animation */
  dx: number;
  dy: number;
  /** Whether some ancestor's width is being animated */
  widthAnimated: boolean;
}

interface Plan {
  dom: Element;
  dx: number;
  dy: number;
  fromWidth: number | null;
  toWidth: number;
}

function getReactKeys(state: EditorState) {
  return reactKeys().spec.key!.getState(state) as { posToKey: Map<number, string> };
}

/**
 * Whether a rect belongs to an element that isn't rendered (e.g. inside a
 * `display: none` ancestor). Its descendants can't be measured either.
 */
function isUnrendered(rect: DOMRect) {
  return rect.width === 0 && rect.height === 0;
}

/**
 * Calls `cb` for every block node in the document, in document order, with
 * the result of the parent's call. Doesn't descend into nodes with inline
 * content or into nodes for which `cb` returns `null`.
 */
function visitBlocks<T>(
  view: EditorView,
  node: Node,
  contentStart: number,
  parentResult: T,
  cb: (pos: number, dom: Element, parentResult: T) => T | null,
) {
  node.forEach((child, offset) => {
    if (!child.isBlock) return;

    const pos = contentStart + offset;
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof Element)) return;

    const result = cb(pos, dom, parentResult);
    if (result === null || child.inlineContent) return;

    visitBlocks(view, child, pos + 1, result, cb);
  });
}

/**
 * Animates block nodes from their old layout to their new layout when a
 * transaction moves or resizes them (the FLIP technique: measure First, apply
 * the change, measure Last, Invert and Play).
 *
 * Only block nodes are measured, and they're matched across the transaction
 * by their `reactKeys` key, so a node that is remounted (e.g. when autogroup
 * wraps it in a new row) still animates from where it was. Position changes
 * are animated with a compositor-only `translate`, relative to the nearest
 * measured ancestor so that nested blocks don't move twice. Width changes are
 * animated directly, but only on the outermost block whose width changed;
 * its descendants and its height follow it through normal layout.
 *
 * Nothing else in the document is measured or styled, so the cost of an
 * update scales with the number of blocks, not the size of the DOM.
 */
export class LayoutAnimator {
  private animations: Animation[] = [];
  private duration: number;
  private easing: string;

  constructor(
    private view: EditorView,
    { duration = DEFAULT_DURATION, easing = DEFAULT_EASING }: LayoutAnimatorOptions = {},
  ) {
    this.duration = duration;
    this.easing = easing;
  }

  /**
   * Whether an animation started by `update` is still running. While it is,
   * blocks are visually displaced from their layout positions, so the DOM
   * can't be used to decide where the pointer is.
   */
  isAnimating() {
    this.animations = this.animations.filter(
      (animation) => animation.playState === "running" || animation.pending,
    );
    return this.animations.length > 0;
  }

  /**
   * Jumps every running animation to its end state.
   */
  complete() {
    for (const animation of this.animations) {
      animation.finish();
    }
    this.animations = [];
  }

  /**
   * Measures every block, runs `callback` (which should synchronously update
   * the DOM, e.g. by dispatching a transaction), and then animates each block
   * from its old layout to its new one.
   */
  update(callback: () => void) {
    const { view } = this;

    // Measure before cancelling, so that an interrupted animation continues
    // from where its blocks visually are
    const before = this.measure(view.state);

    for (const animation of this.animations) {
      animation.cancel();
    }
    this.animations = [];

    callback();

    const plans = this.plan(before);

    for (const plan of plans) {
      this.play(plan);
    }
  }

  private measure(state: EditorState) {
    const { posToKey } = getReactKeys(state);
    const rects = new Map<string, DOMRect>();

    visitBlocks(this.view, state.doc, 0, true, (pos, dom) => {
      const rect = dom.getBoundingClientRect();
      if (isUnrendered(rect)) return null;

      const key = posToKey.get(pos);
      if (key !== undefined) rects.set(key, rect);
      return true;
    });

    return rects;
  }

  private plan(before: Map<string, DOMRect>) {
    const { state } = this.view;
    const { posToKey } = getReactKeys(state);
    const plans: Plan[] = [];

    const root: AncestorFrame = { dx: 0, dy: 0, widthAnimated: false };

    visitBlocks(this.view, state.doc, 0, root, (pos, dom, ancestor) => {
      const rect = dom.getBoundingClientRect();
      if (isUnrendered(rect)) return null;

      const key = posToKey.get(pos);
      const oldRect = key === undefined ? undefined : before.get(key);

      if (!oldRect) return ancestor;

      const dx = oldRect.left - rect.left;
      const dy = oldRect.top - rect.top;
      const animateWidth =
        !ancestor.widthAnimated && Math.abs(oldRect.width - rect.width) > SIZE_TOLERANCE;

      const translateX = dx - ancestor.dx;
      const translateY = dy - ancestor.dy;
      const animateTranslate =
        !ancestor.widthAnimated &&
        (Math.abs(translateX) > POSITION_TOLERANCE || Math.abs(translateY) > POSITION_TOLERANCE);

      if (animateTranslate || animateWidth) {
        plans.push({
          dom,
          dx: animateTranslate ? translateX : 0,
          dy: animateTranslate ? translateY : 0,
          fromWidth: animateWidth ? oldRect.width : null,
          toWidth: rect.width,
        });
      }

      return { dx, dy, widthAnimated: ancestor.widthAnimated || animateWidth };
    });

    return plans;
  }

  private play({ dom, dx, dy, fromWidth, toWidth }: Plan) {
    const options = { duration: this.duration, easing: this.easing };

    if (dx || dy) {
      this.animations.push(
        dom.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0px 0px" }], {
          ...options,
          // Stack on top of any translate the block already has
          composite: "add",
        }),
      );
    }

    if (fromWidth !== null) {
      // Rects are border-box, so the width has to be applied as border-box,
      // and min/max widths must not clamp the in-between values
      const fixed = { boxSizing: "border-box", minWidth: "0px", maxWidth: "none" };
      this.animations.push(
        dom.animate(
          [
            { ...fixed, width: `${fromWidth}px` },
            { ...fixed, width: `${toWidth}px` },
          ],
          options,
        ),
      );
    }
  }
}

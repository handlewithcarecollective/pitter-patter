/**
 * The contract between the browser harness and the Playwright specs.
 *
 * This module is type-only on purpose: specs import it in Node, and it must
 * never pull the library (or React) into the Node process.
 */

export interface HarnessOptions {
  /** Passed straight through to the shuffle plugin. */
  startDragInContentDOM?: boolean;
  /** Render hover decorations. Defaults to true. */
  hoverDecorations?: boolean;
  /** Whether the editor is editable. Defaults to true. */
  editable?: boolean;
}

/** Identifies a block in the harness document. */
export interface BlockRef {
  type: string;
  /** Exact text content. Ignored for nodes without a text block. */
  text?: string;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * A node in the document, with the attributes Shuffle cares about and the
 * rectangle its DOM occupies.
 */
export interface HarnessBlock extends BlockRef {
  /** The node’s position in the document. */
  pos: number;
  /** The first grid column the block occupies, or null for nodes without spans. */
  start: number | null;
  /** The last grid column the block occupies, or null for nodes without spans. */
  end: number | null;
  zIndex: number;
  alignment: string | null;
  /** Distance from the root node; top level blocks are depth 1. */
  depth: number;
  /** Index of the node among each of its ancestors, starting at the doc. */
  path: number[];
  /** Child count, for containers and rows. */
  childCount: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** A drag handle rendered by the library. */
export interface HarnessHandle {
  /** The handle’s label, which is the node type in sentence case. */
  label: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ShuffleHarness {
  /**
   * Replace the document with one built from the given top-level node JSON, and
   * resolve once the editor is mounted, laid out, and idle.
   */
  loadDoc(content: readonly unknown[], options?: HarnessOptions): Promise<void>;
  /** The document as JSON. */
  doc(): unknown;
  /** Every shuffle-relevant node, in document order. */
  blocks(): HarnessBlock[];
  /** Every drag handle currently rendered, in document order. */
  handles(): HarnessHandle[];
  /**
   * A point that hovers `ref` rather than one of its descendants, or null when
   * the block exposes no such point.
   */
  hoverPoint(ref: BlockRef): Point | null;
  /** The x coordinate of the left edge of a skeleton column (1-12). */
  columnLeft(column: number): number;
  /**
   * Append `text` to `ref`.
   */
  remoteInsert(ref: BlockRef, text: string): void;
  /** Whether a shuffle drag is in progress. */
  dragging(): boolean;
  /**
   * The type of every shuffle plugin meta (`"start"`, `"hover"`, `"map"`, ...)
   * dispatched since the document was loaded, in order.
   */
  metas(): string[];
  /**
   * An id for the shuffle plugin's current `hoverPositions` array, which stays
   * the same for as long as the plugin keeps the same array.
   */
  hoverPositionsId(): number;
  /**
   * The CSS properties currently being animated on `ref`'s own DOM (not its
   * descendants'), e.g. `["translate"]` while it slides to a new position.
   */
  animations(ref: BlockRef): string[];
  /**
   * Start recording, every frame, which CSS properties are animated on each of
   * `refs`. Layout animations are over before a move settles, so this is how a
   * spec sees them.
   */
  recordAnimations(refs: BlockRef[]): void;
  /**
   * Stop recording, and return every property seen animating on each of the
   * refs passed to `recordAnimations`, in the same order.
   */
  recordedAnimations(): string[][];
}

declare global {
  interface Window {
    __shuffle: ShuffleHarness;
  }
}

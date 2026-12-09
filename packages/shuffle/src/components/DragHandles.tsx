import {
  reactKeys,
  useEditorEffect,
  useEditorEventCallback,
  useEditorStateSelector,
} from "@handlewithcare/react-prosemirror";
import { sentenceCase } from "change-case";
import { Node } from "prosemirror-model";
import { NodeSelection } from "prosemirror-state";
import {
  ComponentType,
  EventHandler,
  MouseEvent,
  PointerEvent as SyntheticPointerEvent,
  useMemo,
  useState,
} from "react";

import { startDragOnPointerDown } from "../dragHandlers.ts";
import { shufflePluginKey } from "../plugin.ts";
import { ViewDesc } from "../viewDesc.ts";

const EMPTY: { from: number; to: number }[] = [];

type Offsets = {
  left: number;
  top: number;
} | null;

export interface DragHandleProps {
  style: { top: number; left: number; zIndex: number };
  onPointerDown: EventHandler<SyntheticPointerEvent>;
  onMouseEnter: EventHandler<MouseEvent>;
  onMouseLeave: EventHandler<MouseEvent>;
  node: Node;
}

/**
 * A React component that renders the drag handles. This component will render a drag handle for each
 * node that the pointer is currently hovering over. It should be a descendant of the `ProseMirror`
 * component. The `handleComponent` prop can be used to provide a custom handle implementation.
 *
 * @example
 *
 * ```tsx
 * function Editor() {
 *   return (
 *     <ProseMirror defaultState={editorState}>
 *       <ShuffleSkeleton>
 *         <ProseMirrorDoc />
 *         <DragHandles />
 *       </ShuffleSkeleton>
 *     </ProseMirror>
 *   );
 * }
 * ```
 */
export function DragHandles(props: { handleComponent?: ComponentType<DragHandleProps> }) {
  const { handleComponent } = props;

  const hoverPositions = useEditorStateSelector((state) => {
    const shuffleState = shufflePluginKey.getState(state);

    return shuffleState?.hoverPositions ?? EMPTY;
  });

  const hoverStarts = useMemo(
    () => hoverPositions.map(({ from }) => from).toSorted((a, b) => a - b),
    [hoverPositions],
  );

  // We need a key that is stable across transactions!
  const posToKey = useEditorStateSelector((state) => {
    const reactKeyState = reactKeys().spec.key!.getState(state) as {
      posToKey: Map<number, string>;
    };
    return reactKeyState.posToKey;
  });

  // `hoverPositions` keeps its identity across transactions that don't move
  // the hovered nodes, but a doc change can still move their DOM (e.g. a resize
  // changes a block's columns without changing its position)
  const doc = useEditorStateSelector((state) => state.doc);

  const [hoverOffsets, setHoverOffsets] = useState<Offsets[]>([]);

  useEditorEffect(
    (view) => {
      const wrapperDOM = view.dom.closest("[data-shuffle-wrapper]");
      const offsetRect = wrapperDOM?.getBoundingClientRect();

      function computeOffsets(p: number) {
        const nodeDOM = view.nodeDOM(p);
        if (!(nodeDOM instanceof HTMLElement)) return null;
        const nodeRect = nodeDOM.getBoundingClientRect();
        const offsetLeft = offsetRect?.left ?? 0;
        const offsetTop = offsetRect?.top ?? 0;
        return { left: nodeRect.left - offsetLeft, top: nodeRect.top - offsetTop };
      }

      const offsets: Offsets[] = [];

      for (const pos of hoverStarts) {
        const o = computeOffsets(pos);
        const lastO = offsets.at(-1);
        offsets.push(o);
        if (!lastO || !o) continue;

        if (lastO.top > o.top + 8 || lastO.top < o.top - 8) continue;
        if (lastO.left > o.left + 8 || lastO.left < o.left - 8) continue;

        o.left += 32;
      }

      setHoverOffsets(offsets);
    },
    [hoverStarts, doc],
  );

  return (
    <>
      {hoverStarts.map((pos, index) => (
        <DragHandleRenderer
          key={posToKey.get(pos)}
          pos={pos}
          left={hoverOffsets[index]?.left ?? 0}
          top={hoverOffsets[index]?.top ?? 0}
          handleComponent={handleComponent}
        />
      ))}
    </>
  );
}

interface DragHandleRendererProps {
  pos: number;
  left: number;
  top: number;
  handleComponent?: ComponentType<DragHandleProps> | undefined;
}

export function DragHandleRenderer({ pos, left, top, handleComponent }: DragHandleRendererProps) {
  const node = useEditorStateSelector((state) => state.doc.nodeAt(pos));

  const initialZIndex = useEditorStateSelector((state) => state.doc.resolve(pos).depth + 10_000);

  const [hovered, setHovered] = useState(false);

  const zIndex = hovered ? 11_000 : initialZIndex;

  const handlePointerDown = useEditorEventCallback((view, event: SyntheticPointerEvent) => {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));

    const dom = view.nodeDOM(pos);

    const eventTarget = event.target instanceof Element ? event.target : undefined;
    const eventTargetRect = eventTarget?.getBoundingClientRect();

    startDragOnPointerDown(
      view,
      pos,
      dom as HTMLElement & { pmViewDesc?: ViewDesc },
      event.clientX,
      event.clientY,
      eventTargetRect,
    );
  });

  if (!node) return;

  const Handle = handleComponent ?? DragHandle;

  return (
    <Handle
      style={{ top, left, zIndex }}
      node={node}
      onPointerDown={handlePointerDown}
      onMouseEnter={() => {
        setHovered(true);
      }}
      onMouseLeave={() => {
        setHovered(false);
      }}
    />
  );
}

export function DragHandle(props: DragHandleProps) {
  const { style, node, onPointerDown, onMouseEnter, onMouseLeave } = props;
  return (
    // zero-size div wrapper gives the button an anchor so we can set `bottom` instead of setting `top` with
    // `translateY(-100%)`, which can cause a 1-pixel dead zone between the node and the handle on Firefox
    <div style={{ position: "absolute", ...style }}>
      <button
        type="button"
        className="shuffle-drag-handle"
        style={{ bottom: 0 }}
        draggable="false"
        onPointerDown={onPointerDown}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        {sentenceCase(node.type.name)}
      </button>
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Trash2, Copy, Minus, Plus } from 'lucide-react';
import { OrganicText } from './OrganicText.jsx';
import { sanitizePaperText } from '../lib/validation.js';

/**
 * Lag-free 120fps Canva + iOS style interactive vector layer in exact millimeter coordinates.
 * - Keeps all live pointer drag/resize mutations inside local state and commits ONCE on pointerUp,
 *   eliminating parent React re-renders and JSON serialization lag during motion.
 * - Supports clean borderless Canva text boxes (width & font-size resizable + floating iOS pill bar),
 *   draggable & endpoint-resizable arrows, resizable boxes/circles, freehand pen, highlighter, and eraser.
 */
export function PaperCanvasLayer({
  pageIndex,
  tool, // 'text' | 'pen' | 'highlighter' | 'arrow' | 'rect' | 'ellipse' | 'callout' | 'eraser'
  strokeWidthMm = 0.65,
  inkColor = '#111111',
  pxPerMm,
  paperWidthMm,
  paperHeightMm,
  elements,
  onChangeElements,
  activeFontFamily,
  noteStyle = {}
}) {
  const containerRef = useRef(null);
  const [liveElements, setLiveElements] = useState(elements);
  const liveElementsRef = useRef(elements);
  const [selectedId, setSelectedId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState(null);
  const interactionRef = useRef(null); // active drag/resize/endpoint/draw ref

  // Sync incoming elements when not actively dragging
  useEffect(() => {
    if (!interactionRef.current) {
      setLiveElements(elements);
      liveElementsRef.current = elements;
    }
  }, [elements]);

  // Clear selection when switching to drawing tools
  useEffect(() => {
    if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
      setSelectedId(null);
      setEditingId(null);
    }
  }, [tool]);

  const setLocal = (next) => {
    liveElementsRef.current = next;
    setLiveElements(next);
  };

  const commit = (next) => {
    setLocal(next);
    onChangeElements(next);
  };

  const pageElements = liveElements.filter((el) => (el.page ?? 0) === pageIndex);
  const selectedEl = pageElements.find((el) => el.id === selectedId) || null;
  const isDrawingTool = tool !== 'text';

  const getMmFromClient = (clientX, clientY) => {
    const rect = containerRef.current.getBoundingClientRect();
    const xMm = Math.max(0, Math.min(paperWidthMm, (clientX - rect.left) / pxPerMm));
    const yMm = Math.max(0, Math.min(paperHeightMm, (clientY - rect.top) / pxPerMm));
    return [Number(xMm.toFixed(2)), Number(yMm.toFixed(2))];
  };

  const deleteById = (id) => {
    const next = liveElementsRef.current.filter((el) => el.id !== id);
    if (selectedId === id) setSelectedId(null);
    if (editingId === id) setEditingId(null);
    commit(next);
  };

  const duplicateById = (id) => {
    const src = liveElementsRef.current.find((el) => el.id === id);
    if (!src) return;
    const copyId = `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const copy =
      src.type === 'callout'
        ? { ...src, id: copyId, x: Math.min(paperWidthMm - 20, src.x + 6), y: Math.min(paperHeightMm - 10, src.y + 8) }
        : src.type === 'arrow' || src.type === 'rect' || src.type === 'ellipse'
          ? { ...src, id: copyId, x1: src.x1 + 6, y1: src.y1 + 6, x2: src.x2 + 6, y2: src.y2 + 6 }
          : { ...src, id: copyId };
    commit([...liveElementsRef.current, copy]);
    setSelectedId(copyId);
  };

  const hitTestErase = (xMm, yMm) => {
    const tol = 4.5;
    const target = liveElementsRef.current.find((el) => {
      if ((el.page ?? 0) !== pageIndex) return false;
      if (el.type === 'pen' || el.type === 'highlighter') {
        return (el.points || []).some(([px, py]) => Math.hypot(px - xMm, py - yMm) <= tol);
      }
      if (el.type === 'arrow' || el.type === 'rect' || el.type === 'ellipse') {
        const minX = Math.min(el.x1, el.x2) - tol;
        const maxX = Math.max(el.x1, el.x2) + tol;
        const minY = Math.min(el.y1, el.y2) - tol;
        const maxY = Math.max(el.y1, el.y2) + tol;
        return xMm >= minX && xMm <= maxX && yMm >= minY && yMm <= maxY;
      }
      if (el.type === 'callout') {
        const w = el.widthMm || 54;
        return xMm >= el.x - 3 && xMm <= el.x + w + 3 && yMm >= el.y - 3 && yMm <= el.y + 18;
      }
      return false;
    });
    if (target) deleteById(target.id);
  };

  // Start drag / resize / endpoint manipulation via Pointer Capture (zero lag, zero drop)
  const beginManipulation = (e, config) => {
    e.stopPropagation();
    e.preventDefault();
    const [startX, startY] = getMmFromClient(e.clientX, e.clientY);
    interactionRef.current = {
      ...config,
      startX,
      startY,
      moved: false
    };
    setSelectedId(config.id);

    const onMove = (ev) => {
      const act = interactionRef.current;
      if (!act) return;
      const [cx, cy] = getMmFromClient(ev.clientX, ev.clientY);
      const dx = cx - act.startX;
      const dy = cy - act.startY;
      if (Math.hypot(dx, dy) > 0.25) act.moved = true;

      const updated = liveElementsRef.current.map((el) => {
        if (el.id !== act.id) return el;

        if (act.kind === 'move-callout') {
          return {
            ...el,
            x: Number(Math.max(2, Math.min(paperWidthMm - 18, act.orig.x + dx)).toFixed(2)),
            y: Number(Math.max(2, Math.min(paperHeightMm - 8, act.orig.y + dy)).toFixed(2))
          };
        }

        if (act.kind === 'resize-callout-w') {
          const nextW = Math.max(22, Math.min(paperWidthMm - el.x - 4, act.orig.widthMm + dx));
          return { ...el, widthMm: Number(nextW.toFixed(1)) };
        }

        if (act.kind === 'resize-callout-left') {
          const maxShift = act.orig.widthMm - 22;
          const shift = Math.max(-act.orig.x + 2, Math.min(maxShift, dx));
          return {
            ...el,
            x: Number((act.orig.x + shift).toFixed(2)),
            widthMm: Number((act.orig.widthMm - shift).toFixed(1))
          };
        }

        if (act.kind === 'resize-callout-scale') {
          const nextW = Math.max(24, Math.min(paperWidthMm - el.x - 4, act.orig.widthMm + dx));
          const ratio = nextW / Math.max(24, act.orig.widthMm);
          const nextPt = Math.max(9, Math.min(34, Number((act.orig.fontSizePt * ratio).toFixed(1))));
          return { ...el, widthMm: Number(nextW.toFixed(1)), fontSizePt: nextPt };
        }

        if (act.kind === 'move-shape') {
          return {
            ...el,
            x1: Number((act.orig.x1 + dx).toFixed(2)),
            y1: Number((act.orig.y1 + dy).toFixed(2)),
            x2: Number((act.orig.x2 + dx).toFixed(2)),
            y2: Number((act.orig.y2 + dy).toFixed(2))
          };
        }

        if (act.kind === 'arrow-start') {
          return { ...el, x1: Number(cx.toFixed(2)), y1: Number(cy.toFixed(2)) };
        }

        if (act.kind === 'arrow-end') {
          return { ...el, x2: Number(cx.toFixed(2)), y2: Number(cy.toFixed(2)) };
        }

        if (act.kind === 'shape-corner') {
          const next = { ...el };
          if (act.corner.includes('w')) next.x1 = Number(cx.toFixed(2));
          if (act.corner.includes('e')) next.x2 = Number(cx.toFixed(2));
          if (act.corner.includes('n')) next.y1 = Number(cy.toFixed(2));
          if (act.corner.includes('s')) next.y2 = Number(cy.toFixed(2));
          return next;
        }

        return el;
      });

      setLocal(updated);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const act = interactionRef.current;
      interactionRef.current = null;
      if (act?.moved) {
        onChangeElements(liveElementsRef.current);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Canvas background pointer handlers for creating new drawings / shapes / text boxes
  const handleCanvasPointerDown = (e) => {
    if (e.target.closest?.('.canva-textbox') || e.target.closest?.('.ios-float-bar')) return;

    // Clicking empty paper deselects any active text box / shape
    if (selectedId) {
      setSelectedId(null);
      setEditingId(null);
    }

    if (!isDrawingTool) return;
    e.preventDefault();
    e.stopPropagation();

    const [x, y] = getMmFromClient(e.clientX, e.clientY);

    if (tool === 'eraser') {
      interactionRef.current = { kind: 'erasing' };
      hitTestErase(x, y);
      return;
    }

    if (tool === 'callout') {
      const id = `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const next = {
        id,
        page: pageIndex,
        type: 'callout',
        x: Math.min(paperWidthMm - 58, x),
        y,
        widthMm: 62,
        fontSizePt: 14,
        text: 'Type here…',
        color: inkColor
      };
      commit([...liveElementsRef.current, next]);
      setSelectedId(id);
      setEditingId(id);
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      const newDraft = {
        id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        page: pageIndex,
        type: tool,
        color: inkColor,
        widthMm: tool === 'highlighter' ? 4.2 : strokeWidthMm,
        points: [[x, y]]
      };
      interactionRef.current = { kind: 'drawing', draft: newDraft };
      setDraft(newDraft);
      return;
    }

    if (tool === 'arrow' || tool === 'rect' || tool === 'ellipse') {
      const newDraft = {
        id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        page: pageIndex,
        type: tool,
        color: inkColor,
        widthMm: strokeWidthMm,
        x1: x,
        y1: y,
        x2: x,
        y2: y
      };
      interactionRef.current = { kind: 'drawing', draft: newDraft };
      setDraft(newDraft);
    }
  };

  const handleCanvasPointerMove = (e) => {
    const act = interactionRef.current;
    if (!act || (act.kind !== 'drawing' && act.kind !== 'erasing')) return;
    e.preventDefault();
    const [x, y] = getMmFromClient(e.clientX, e.clientY);

    if (act.kind === 'erasing') {
      hitTestErase(x, y);
      return;
    }

    const d = act.draft;
    if (d.type === 'pen' || d.type === 'highlighter') {
      const last = d.points[d.points.length - 1];
      if (!last || Math.hypot(x - last[0], y - last[1]) >= 0.45) {
        const nextDraft = { ...d, points: [...d.points, [x, y]] };
        act.draft = nextDraft;
        setDraft(nextDraft);
      }
    } else {
      const nextDraft = { ...d, x2: x, y2: y };
      act.draft = nextDraft;
      setDraft(nextDraft);
    }
  };

  const handleCanvasPointerUp = () => {
    const act = interactionRef.current;
    if (!act || (act.kind !== 'drawing' && act.kind !== 'erasing')) return;
    interactionRef.current = null;
    if (act.kind === 'drawing' && act.draft) {
      const d = act.draft;
      const isTinyShape =
        (d.type === 'arrow' || d.type === 'rect' || d.type === 'ellipse') &&
        Math.hypot(d.x2 - d.x1, d.y2 - d.y1) < 2;
      if (!isTinyShape) {
        commit([...liveElementsRef.current, d]);
        if (d.type === 'arrow' || d.type === 'rect' || d.type === 'ellipse') {
          setSelectedId(d.id);
        }
      }
      setDraft(null);
    }
  };

  const renderShapeSvg = (el, isDraft = false) => {
    const isSel = !isDraft && selectedId === el.id;

    if (el.type === 'pen' || el.type === 'highlighter') {
      const pts = el.points || [];
      if (!pts.length) return null;
      const d =
        pts.length === 1
          ? `M ${pts[0][0]} ${pts[0][1]} L ${pts[0][0] + 0.15} ${pts[0][1] + 0.15}`
          : pts.map(([px, py], i) => `${i === 0 ? 'M' : 'L'} ${px} ${py}`).join(' ');
      return (
        <path
          key={el.id}
          d={d}
          fill="none"
          stroke={el.color || '#111111'}
          strokeWidth={el.widthMm || 0.65}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={el.type === 'highlighter' ? 0.16 : 0.92}
          style={{ pointerEvents: 'none' }}
        />
      );
    }

    if (el.type === 'arrow') {
      const dx = el.x2 - el.x1;
      const dy = el.y2 - el.y1;
      const angle = Math.atan2(dy, dx);
      const headLen = Math.max(3.4, Math.min(6.8, Math.hypot(dx, dy) * 0.22));
      const ax1 = el.x2 - headLen * Math.cos(angle - Math.PI / 6);
      const ay1 = el.y2 - headLen * Math.sin(angle - Math.PI / 6);
      const ax2 = el.x2 - headLen * Math.cos(angle + Math.PI / 6);
      const ay2 = el.y2 - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g key={el.id}>
          {/* Wide invisible hit target so arrow is effortless to click & drag */}
          {!isDraft && (
            <path
              d={`M ${el.x1} ${el.y1} L ${el.x2} ${el.y2}`}
              fill="none"
              stroke="transparent"
              strokeWidth={5.5}
              style={{ pointerEvents: 'stroke', cursor: tool === 'eraser' ? 'not-allowed' : 'grab' }}
              onPointerDown={(e) => {
                if (tool === 'eraser') {
                  e.stopPropagation();
                  deleteById(el.id);
                  return;
                }
                beginManipulation(e, { kind: 'move-shape', id: el.id, orig: { ...el } });
              }}
            />
          )}
          <g
            stroke={el.color || '#111111'}
            fill="none"
            strokeWidth={el.widthMm || 0.7}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ pointerEvents: 'none' }}
          >
            <path d={`M ${el.x1} ${el.y1} L ${el.x2} ${el.y2}`} />
            <path d={`M ${ax1} ${ay1} L ${el.x2} ${el.y2} L ${ax2} ${ay2}`} />
          </g>
          {/* Draggable Start & End Endpoint Handles when selected */}
          {isSel && (
            <>
              <circle
                cx={el.x1}
                cy={el.y1}
                r={2.2}
                fill="#FFFFFF"
                stroke="#111111"
                strokeWidth={0.7}
                style={{ pointerEvents: 'all', cursor: 'move' }}
                onPointerDown={(e) => beginManipulation(e, { kind: 'arrow-start', id: el.id, orig: { ...el } })}
              />
              <circle
                cx={el.x2}
                cy={el.y2}
                r={2.2}
                fill="#111111"
                stroke="#FFFFFF"
                strokeWidth={0.6}
                style={{ pointerEvents: 'all', cursor: 'move' }}
                onPointerDown={(e) => beginManipulation(e, { kind: 'arrow-end', id: el.id, orig: { ...el } })}
              />
            </>
          )}
        </g>
      );
    }

    if (el.type === 'rect' || el.type === 'ellipse') {
      const x = Math.min(el.x1, el.x2);
      const y = Math.min(el.y1, el.y2);
      const w = Math.abs(el.x2 - el.x1);
      const h = Math.abs(el.y2 - el.y1);
      return (
        <g key={el.id}>
          {el.type === 'rect' ? (
            <>
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx={1.1}
                fill="transparent"
                stroke={el.color || '#111111'}
                strokeWidth={el.widthMm || 0.65}
                style={{ pointerEvents: isDraft ? 'none' : 'stroke', cursor: tool === 'eraser' ? 'not-allowed' : 'grab' }}
                onPointerDown={(e) => {
                  if (tool === 'eraser') {
                    e.stopPropagation();
                    deleteById(el.id);
                    return;
                  }
                  beginManipulation(e, { kind: 'move-shape', id: el.id, orig: { ...el } });
                }}
              />
              <rect
                x={x + 0.3}
                y={y - 0.2}
                width={w}
                height={h}
                rx={1.3}
                fill="none"
                stroke={el.color || '#111111'}
                strokeWidth={(el.widthMm || 0.65) * 0.55}
                opacity={0.42}
                style={{ pointerEvents: 'none' }}
              />
            </>
          ) : (
            <ellipse
              cx={x + w / 2}
              cy={y + h / 2}
              rx={w / 2}
              ry={h / 2}
              fill="transparent"
              stroke={el.color || '#111111'}
              strokeWidth={el.widthMm || 0.65}
              style={{ pointerEvents: isDraft ? 'none' : 'stroke', cursor: tool === 'eraser' ? 'not-allowed' : 'grab' }}
              onPointerDown={(e) => {
                if (tool === 'eraser') {
                  e.stopPropagation();
                  deleteById(el.id);
                  return;
                }
                beginManipulation(e, { kind: 'move-shape', id: el.id, orig: { ...el } });
              }}
            />
          )}

          {isSel && (
            <>
              <rect
                x={x - 0.8}
                y={y - 0.8}
                width={w + 1.6}
                height={h + 1.6}
                fill="none"
                stroke="#111111"
                strokeWidth={0.35}
                strokeDasharray="1.4 1.2"
                style={{ pointerEvents: 'none' }}
              />
              {[
                { key: 'nw', cx: el.x1, cy: el.y1 },
                { key: 'ne', cx: el.x2, cy: el.y1 },
                { key: 'sw', cx: el.x1, cy: el.y2 },
                { key: 'se', cx: el.x2, cy: el.y2 }
              ].map((pt) => (
                <circle
                  key={pt.key}
                  cx={pt.cx}
                  cy={pt.cy}
                  r={2.0}
                  fill="#FFFFFF"
                  stroke="#111111"
                  strokeWidth={0.65}
                  style={{ pointerEvents: 'all', cursor: 'nwse-resize' }}
                  onPointerDown={(e) =>
                    beginManipulation(e, {
                      kind: 'shape-corner',
                      corner: pt.key,
                      id: el.id,
                      orig: { ...el }
                    })
                  }
                />
              ))}
            </>
          )}
        </g>
      );
    }

    return null;
  };

  const callouts = pageElements.filter((el) => el.type === 'callout');

  // Floating iOS quick bar position for selected Arrow / Box / Circle
  const selectedShapeBarPos =
    selectedEl && selectedEl.type !== 'callout'
      ? {
          left: Math.max(8, Math.min(paperWidthMm - 36, (selectedEl.x1 + selectedEl.x2) / 2)) * pxPerMm,
          top: Math.max(8, Math.min(selectedEl.y1, selectedEl.y2) - 10) * pxPerMm
        }
      : null;

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: isDrawingTool ? 8 : 5,
        pointerEvents: isDrawingTool ? 'auto' : 'none',
        cursor:
          tool === 'eraser'
            ? 'not-allowed'
            : tool === 'callout'
              ? 'text'
              : isDrawingTool
                ? 'crosshair'
                : 'default'
      }}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={handleCanvasPointerUp}
      onPointerCancel={handleCanvasPointerUp}
    >
      <svg
        viewBox={`0 0 ${paperWidthMm} ${paperHeightMm}`}
        width="100%"
        height="100%"
        style={{ display: 'block', touchAction: isDrawingTool ? 'none' : 'auto', pointerEvents: 'none' }}
      >
        {pageElements.map((el) => renderShapeSvg(el, false))}
        {draft && renderShapeSvg(draft, true)}
      </svg>

      {/* Floating iOS Pill Bar for selected Arrow / Box / Circle */}
      {selectedShapeBarPos && (
        <div
          className="ios-float-bar"
          style={{
            left: `${selectedShapeBarPos.left}px`,
            top: `${selectedShapeBarPos.top}px`,
            transform: 'translate(-50%, -100%)'
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="ios-float-btn"
            title="Duplicate"
            onClick={() => duplicateById(selectedEl.id)}
          >
            <Copy size={12} />
          </button>
          <button
            type="button"
            className="ios-float-btn"
            title="Delete"
            onClick={() => deleteById(selectedEl.id)}
          >
            <Trash2 size={12} />
          </button>
        </div>
      )}

      {/* Clean Canva + iOS Borderless Resizable Text Boxes */}
      {callouts.map((c) => {
        const isSel = selectedId === c.id;
        const isEditing = editingId === c.id;
        const widthMm = c.widthMm || 60;
        const fontPt = c.fontSizePt || 14;
        const fontPx = fontPt * 0.35278 * pxPerMm;

        return (
          <div
            key={c.id}
            className={`canva-textbox ${isSel ? 'selected' : ''} ${isEditing ? 'editing' : ''}`}
            style={{
              left: `${c.x * pxPerMm}px`,
              top: `${c.y * pxPerMm}px`,
              width: `${widthMm * pxPerMm}px`,
              fontFamily: activeFontFamily,
              fontSize: `${fontPx}px`,
              color: c.color || '#111111'
            }}
            onPointerDown={(e) => {
              if (tool === 'eraser') {
                e.stopPropagation();
                deleteById(c.id);
                return;
              }
              if (isEditing) {
                e.stopPropagation();
                return;
              }
              beginManipulation(e, {
                kind: 'move-callout',
                id: c.id,
                orig: { x: c.x, y: c.y, widthMm, fontSizePt: fontPt }
              });
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setSelectedId(c.id);
              setEditingId(c.id);
            }}
          >
            {/* Floating iOS Formatting Pill above selected Canva Text Box */}
            {isSel && (
              <div
                className="ios-float-bar"
                style={{ left: '50%', top: -10, transform: 'translate(-50%, -100%)' }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="ios-float-btn"
                  title="Smaller text"
                  onClick={() =>
                    commit(
                      liveElementsRef.current.map((el) =>
                        el.id === c.id
                          ? { ...el, fontSizePt: Math.max(9, Number(((el.fontSizePt || 14) - 1.5).toFixed(1))) }
                          : el
                      )
                    )
                  }
                >
                  <Minus size={11} />
                </button>
                <span className="ios-float-size">{Math.round(fontPt)}pt</span>
                <button
                  type="button"
                  className="ios-float-btn"
                  title="Larger text"
                  onClick={() =>
                    commit(
                      liveElementsRef.current.map((el) =>
                        el.id === c.id
                          ? { ...el, fontSizePt: Math.min(34, Number(((el.fontSizePt || 14) + 1.5).toFixed(1))) }
                          : el
                      )
                    )
                  }
                >
                  <Plus size={11} />
                </button>
                <span className="ios-float-sep" />
                <button
                  type="button"
                  className="ios-float-btn"
                  title="Duplicate"
                  onClick={() => duplicateById(c.id)}
                >
                  <Copy size={11} />
                </button>
                <button
                  type="button"
                  className="ios-float-btn"
                  title="Delete"
                  onClick={() => deleteById(c.id)}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            )}

            {/* Text Content or Borderless Inline Auto-Wrap Textarea */}
            {isEditing ? (
              <textarea
                autoFocus
                rows={Math.max(1, (c.text || '').split('\n').length)}
                className="canva-textbox-input"
                value={c.text}
                maxLength={240}
                style={{
                  fontFamily: activeFontFamily,
                  fontSize: `${fontPx}px`,
                  color: c.color || '#111111'
                }}
                onChange={(e) => {
                  const clean = sanitizePaperText(e.target.value, 240);
                  setLocal(
                    liveElementsRef.current.map((el) =>
                      el.id === c.id ? { ...el, text: clean } : el
                    )
                  );
                }}
                onBlur={() => {
                  setEditingId(null);
                  onChangeElements(liveElementsRef.current);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setEditingId(null);
                    onChangeElements(liveElementsRef.current);
                  }
                }}
              />
            ) : (
              <div className="canva-textbox-display">
                {(c.text || 'Type here…').split('\n').map((ln, idx) => (
                  <div key={idx}>
                    <OrganicText
                      text={ln}
                      lineIndex={pageIndex * 50 + idx + 200}
                      note={noteStyle}
                      pxPerMm={pxPerMm}
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Canva-Style Side Width Pill Handles + Corner Scale Handle */}
            {isSel && !isEditing && (
              <>
                <span
                  className="canva-handle-pill left"
                  title="Resize width"
                  onPointerDown={(e) =>
                    beginManipulation(e, {
                      kind: 'resize-callout-left',
                      id: c.id,
                      orig: { x: c.x, y: c.y, widthMm, fontSizePt: fontPt }
                    })
                  }
                />
                <span
                  className="canva-handle-pill right"
                  title="Resize width"
                  onPointerDown={(e) =>
                    beginManipulation(e, {
                      kind: 'resize-callout-w',
                      id: c.id,
                      orig: { x: c.x, y: c.y, widthMm, fontSizePt: fontPt }
                    })
                  }
                />
                <span
                  className="canva-handle-dot se"
                  title="Drag to scale text size"
                  onPointerDown={(e) =>
                    beginManipulation(e, {
                      kind: 'resize-callout-scale',
                      id: c.id,
                      orig: { x: c.x, y: c.y, widthMm, fontSizePt: fontPt }
                    })
                  }
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

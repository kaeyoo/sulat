import React, { useEffect, useRef, useState } from 'react';
import { Trash2, Copy } from 'lucide-react';
import { OrganicText } from './OrganicText.jsx';
import { sanitizePaperText } from '../lib/validation.js';

/**
 * Lag-free rAF-batched Canva + iOS style interactive vector layer in exact millimeter coordinates.
 * - Caches container bounding rect ONCE on pointerDown (zero layout reflow during pointerMove).
 * - Batches visual moves/draws via requestAnimationFrame and commits ONCE on pointerUp.
 * - Supports borderless Canva text boxes (width & corner font-scale handles + Copy/Delete pill),
 *   touch-friendly tap-to-edit on already-selected text boxes, draggable & endpoint-resizable arrows,
 *   normalized corner-resizable boxes/circles, freehand pen, highlighter, and eraser.
 */
export const PaperCanvasLayer = React.memo(function PaperCanvasLayer({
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
  variantFamilies = [],
  noteStyle = {}
}) {
  const containerRef = useRef(null);
  const [liveElements, setLiveElements] = useState(elements);
  const liveElementsRef = useRef(elements);
  const [selectedId, setSelectedId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState(null);
  const interactionRef = useRef(null);
  const rafRef = useRef(null);
  const pendingElementsRef = useRef(null);
  const pendingDraftRef = useRef(null);

  // Sync incoming elements when not actively manipulating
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

  // Deselect cleanly when clicking/tapping anywhere outside canvas items (works in Text mode too!)
  useEffect(() => {
    if (!selectedId) return undefined;
    const onOutsidePointerDown = (e) => {
      if (
        e.target.closest?.('.canva-textbox') ||
        e.target.closest?.('.ios-float-bar') ||
        e.target.closest?.('[data-canvas-interactive="true"]')
      ) {
        return;
      }
      setSelectedId(null);
      setEditingId(null);
    };
    document.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => document.removeEventListener('pointerdown', onOutsidePointerDown, true);
  }, [selectedId]);

  // Cancel any queued animation frame on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const setLocalImmediate = (next) => {
    liveElementsRef.current = next;
    setLiveElements(next);
  };

  const scheduleLocalFlush = (nextElements = null, nextDraft = null) => {
    if (nextElements) {
      liveElementsRef.current = nextElements;
      pendingElementsRef.current = nextElements;
    }
    if (nextDraft !== null) {
      pendingDraftRef.current = nextDraft;
    }
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (pendingElementsRef.current) {
        setLiveElements(pendingElementsRef.current);
        pendingElementsRef.current = null;
      }
      if (pendingDraftRef.current !== null) {
        setDraft(pendingDraftRef.current);
        pendingDraftRef.current = null;
      }
    });
  };

  const commit = (next) => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      pendingElementsRef.current = null;
    }
    setLocalImmediate(next);
    onChangeElements(next);
  };

  const pageElements = liveElements.filter(
    (el) => el.type !== 'style_meta' && (el.page ?? 0) === pageIndex
  );
  const selectedEl = pageElements.find((el) => el.id === selectedId) || null;
  const isDrawingTool = tool !== 'text';

  const getMmFromRect = (rect, clientX, clientY) => {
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
        ? {
            ...src,
            id: copyId,
            x: Math.min(paperWidthMm - 20, src.x + 6),
            y: Math.min(paperHeightMm - 10, src.y + 8)
          }
        : src.type === 'arrow' || src.type === 'rect' || src.type === 'ellipse'
          ? {
              ...src,
              id: copyId,
              x1: src.x1 + 6,
              y1: src.y1 + 6,
              x2: src.x2 + 6,
              y2: src.y2 + 6
            }
          : { ...src, id: copyId };
    commit([...liveElementsRef.current, copy]);
    setSelectedId(copyId);
  };

  const hitTestErase = (xMm, yMm) => {
    const tol = 4.5;
    const target = liveElementsRef.current.find((el) => {
      if (el.type === 'style_meta' || (el.page ?? 0) !== pageIndex) return false;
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

  // Start drag / resize / endpoint manipulation with cached rect & rAF-throttled motion
  const beginManipulation = (e, config) => {
    e.stopPropagation();
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const [startX, startY] = getMmFromRect(rect, e.clientX, e.clientY);
    const wasSelected = selectedId === config.id;

    interactionRef.current = {
      ...config,
      rect,
      startX,
      startY,
      moved: false,
      wasSelected
    };
    setSelectedId(config.id);

    const onMove = (ev) => {
      const act = interactionRef.current;
      if (!act) return;
      const [cx, cy] = getMmFromRect(act.rect, ev.clientX, ev.clientY);
      const dx = cx - act.startX;
      const dy = cy - act.startY;
      if (Math.hypot(dx, dy) > 0.35) act.moved = true;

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

      scheduleLocalFlush(updated);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const act = interactionRef.current;
      interactionRef.current = null;
      if (act?.moved) {
        // Normalize rect/ellipse bounds so corner handles always match NW/NE/SW/SE cleanly
        const normalized = liveElementsRef.current.map((el) => {
          if (el.id === act.id && (el.type === 'rect' || el.type === 'ellipse')) {
            return {
              ...el,
              x1: Math.min(el.x1, el.x2),
              y1: Math.min(el.y1, el.y2),
              x2: Math.max(el.x1, el.x2),
              y2: Math.max(el.y1, el.y2)
            };
          }
          return el;
        });
        commit(normalized);
      } else if (act?.kind === 'move-callout' && act.wasSelected) {
        // Touch-friendly: tapping an already-selected text box enters edit mode cleanly
        setEditingId(act.id);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Canvas background pointer handlers for creating new drawings / shapes / text boxes
  const handleCanvasPointerDown = (e) => {
    if (e.target.closest?.('.canva-textbox') || e.target.closest?.('.ios-float-bar')) return;

    if (selectedId) {
      setSelectedId(null);
      setEditingId(null);
    }

    if (!isDrawingTool) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    e.stopPropagation();

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore if unsupported
    }

    const [x, y] = getMmFromRect(rect, e.clientX, e.clientY);

    if (tool === 'eraser') {
      interactionRef.current = { kind: 'erasing', rect };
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
      interactionRef.current = { kind: 'drawing', rect, draft: newDraft };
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
      interactionRef.current = { kind: 'drawing', rect, draft: newDraft };
      setDraft(newDraft);
    }
  };

  const handleCanvasPointerMove = (e) => {
    const act = interactionRef.current;
    if (!act || (act.kind !== 'drawing' && act.kind !== 'erasing')) return;
    e.preventDefault();
    const [x, y] = getMmFromRect(act.rect, e.clientX, e.clientY);

    if (act.kind === 'erasing') {
      hitTestErase(x, y);
      return;
    }

    const d = act.draft;
    if (d.type === 'pen' || d.type === 'highlighter') {
      const last = d.points[d.points.length - 1];
      if (!last || Math.hypot(x - last[0], y - last[1]) >= 0.55) {
        const nextDraft = { ...d, points: [...d.points, [x, y]] };
        act.draft = nextDraft;
        scheduleLocalFlush(null, nextDraft);
      }
    } else {
      const nextDraft = { ...d, x2: x, y2: y };
      act.draft = nextDraft;
      scheduleLocalFlush(null, nextDraft);
    }
  };

  const handleCanvasPointerUp = () => {
    const act = interactionRef.current;
    if (!act || (act.kind !== 'drawing' && act.kind !== 'erasing')) return;
    interactionRef.current = null;
    pendingDraftRef.current = null;
    if (act.kind === 'drawing' && act.draft) {
      let d = act.draft;
      const isTinyShape =
        (d.type === 'arrow' || d.type === 'rect' || d.type === 'ellipse') &&
        Math.hypot(d.x2 - d.x1, d.y2 - d.y1) < 2;
      if (!isTinyShape) {
        if (d.type === 'rect' || d.type === 'ellipse') {
          d = {
            ...d,
            x1: Math.min(d.x1, d.x2),
            y1: Math.min(d.y1, d.y2),
            x2: Math.max(d.x1, d.x2),
            y2: Math.max(d.y1, d.y2)
          };
        }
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
        <g key={el.id} data-canvas-interactive="true">
          {!isDraft && (
            <path
              d={`M ${el.x1} ${el.y1} L ${el.x2} ${el.y2}`}
              fill="none"
              stroke="transparent"
              strokeWidth={6}
              style={{
                pointerEvents: 'stroke',
                cursor: tool === 'eraser' ? 'not-allowed' : 'grab'
              }}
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
          {isSel && (
            <>
              <circle
                cx={el.x1}
                cy={el.y1}
                r={2.3}
                fill="#FFFFFF"
                stroke="#111111"
                strokeWidth={0.7}
                style={{ pointerEvents: 'all', cursor: 'move' }}
                onPointerDown={(e) =>
                  beginManipulation(e, { kind: 'arrow-start', id: el.id, orig: { ...el } })
                }
              />
              <circle
                cx={el.x2}
                cy={el.y2}
                r={2.3}
                fill="#111111"
                stroke="#FFFFFF"
                strokeWidth={0.6}
                style={{ pointerEvents: 'all', cursor: 'move' }}
                onPointerDown={(e) =>
                  beginManipulation(e, { kind: 'arrow-end', id: el.id, orig: { ...el } })
                }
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
        <g key={el.id} data-canvas-interactive="true">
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
                style={{
                  pointerEvents: isDraft ? 'none' : 'stroke',
                  cursor: tool === 'eraser' ? 'not-allowed' : 'grab'
                }}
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
              style={{
                pointerEvents: isDraft ? 'none' : 'stroke',
                cursor: tool === 'eraser' ? 'not-allowed' : 'grab'
              }}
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
                { key: 'nw', cx: x, cy: y },
                { key: 'ne', cx: x + w, cy: y },
                { key: 'sw', cx: x, cy: y + h },
                { key: 'se', cx: x + w, cy: y + h }
              ].map((pt) => (
                <circle
                  key={pt.key}
                  cx={pt.cx}
                  cy={pt.cy}
                  r={2.1}
                  fill="#FFFFFF"
                  stroke="#111111"
                  strokeWidth={0.65}
                  style={{ pointerEvents: 'all', cursor: 'nwse-resize' }}
                  onPointerDown={(e) =>
                    beginManipulation(e, {
                      kind: 'shape-corner',
                      corner: pt.key,
                      id: el.id,
                      orig: { ...el, x1: x, y1: y, x2: x + w, y2: y + h }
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

  const selectedShapeBarPos =
    selectedEl && selectedEl.type !== 'callout'
      ? {
          left:
            Math.max(8, Math.min(paperWidthMm - 36, (selectedEl.x1 + selectedEl.x2) / 2)) *
            pxPerMm,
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
        touchAction: isDrawingTool ? 'none' : 'auto',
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
        style={{
          display: 'block',
          touchAction: isDrawingTool ? 'none' : 'auto',
          pointerEvents: 'none'
        }}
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
            title="Copy"
            aria-label="Copy shape"
            onClick={() => duplicateById(selectedEl.id)}
          >
            <Copy size={12} />
          </button>
          <button
            type="button"
            className="ios-float-btn"
            title="Delete"
            aria-label="Delete shape"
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
            {/* Minimal Floating iOS Pill above selected Canva Text Box: Copy & Delete only */}
            {isSel && (
              <div
                className="ios-float-bar"
                style={{ left: '50%', top: -10, transform: 'translate(-50%, -100%)' }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="ios-float-btn"
                  title="Copy"
                  aria-label="Copy text box"
                  onClick={() => duplicateById(c.id)}
                >
                  <Copy size={12} />
                </button>
                <button
                  type="button"
                  className="ios-float-btn"
                  title="Delete"
                  aria-label="Delete text box"
                  onClick={() => deleteById(c.id)}
                >
                  <Trash2 size={12} />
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
                  setLocalImmediate(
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
                      variantFamilies={variantFamilies}
                      inkColor={c.color || inkColor}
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
});

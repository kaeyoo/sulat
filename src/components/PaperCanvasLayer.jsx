import React, { useRef, useState } from 'react';
import { OrganicText } from './OrganicText.jsx';
import { sanitizePaperText } from '../lib/validation.js';

/**
 * Excalidraw-style interactive vector canvas layer operating in exact physical millimeter coordinates.
 * Supports: freehand pen, translucent highlighter, sketchy arrows, rectangles, ellipses,
 * draggable inline-editable callout notes, and click/sweep eraser.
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
  activeFontFamily
}) {
  const svgRef = useRef(null);
  const [draft, setDraft] = useState(null);
  const [draggingCallout, setDraggingCallout] = useState(null);
  const [editingCalloutId, setEditingCalloutId] = useState(null);

  const pageElements = elements.filter((el) => (el.page ?? 0) === pageIndex);
  const isInteractive = tool !== 'text';

  const getMmPos = (e) => {
    const rect = svgRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const xMm = Math.max(0, Math.min(paperWidthMm, (clientX - rect.left) / pxPerMm));
    const yMm = Math.max(0, Math.min(paperHeightMm, (clientY - rect.top) / pxPerMm));
    return [Number(xMm.toFixed(2)), Number(yMm.toFixed(2))];
  };

  const removeElementById = (id) => {
    onChangeElements(elements.filter((el) => el.id !== id));
  };

  const hitTestErase = (xMm, yMm) => {
    const tol = 4.5;
    const toRemove = pageElements.find((el) => {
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
        return Math.abs(el.x - xMm) <= 22 && Math.abs(el.y - yMm) <= 8;
      }
      return false;
    });
    if (toRemove) removeElementById(toRemove.id);
  };

  const handlePointerDown = (e) => {
    if (!isInteractive) return;
    if (e.target.closest?.('.paper-callout-box')) return;
    e.preventDefault();
    const [x, y] = getMmPos(e);

    if (tool === 'eraser') {
      setDraft({ type: 'eraser' });
      hitTestErase(x, y);
      return;
    }

    if (tool === 'callout') {
      const id = `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const next = {
        id,
        page: pageIndex,
        type: 'callout',
        x,
        y,
        text: 'Margin note',
        color: inkColor
      };
      onChangeElements([...elements, next]);
      setEditingCalloutId(id);
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      setDraft({
        id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        page: pageIndex,
        type: tool,
        color: inkColor,
        widthMm: tool === 'highlighter' ? 4.2 : strokeWidthMm,
        points: [[x, y]]
      });
      return;
    }

    if (tool === 'arrow' || tool === 'rect' || tool === 'ellipse') {
      setDraft({
        id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        page: pageIndex,
        type: tool,
        color: inkColor,
        widthMm: strokeWidthMm,
        x1: x,
        y1: y,
        x2: x,
        y2: y
      });
    }
  };

  const handlePointerMove = (e) => {
    if (draggingCallout) {
      e.preventDefault();
      const [x, y] = getMmPos(e);
      onChangeElements(
        elements.map((el) =>
          el.id === draggingCallout.id
            ? { ...el, x: Number((x - draggingCallout.dx).toFixed(2)), y: Number((y - draggingCallout.dy).toFixed(2)) }
            : el
        )
      );
      return;
    }

    if (!draft) return;
    e.preventDefault();
    const [x, y] = getMmPos(e);

    if (draft.type === 'eraser') {
      hitTestErase(x, y);
      return;
    }

    if (draft.type === 'pen' || draft.type === 'highlighter') {
      const last = draft.points[draft.points.length - 1];
      if (!last || Math.hypot(x - last[0], y - last[1]) >= 0.45) {
        setDraft((prev) => ({ ...prev, points: [...prev.points, [x, y]] }));
      }
      return;
    }

    setDraft((prev) => ({ ...prev, x2: x, y2: y }));
  };

  const handlePointerUp = () => {
    if (draggingCallout) {
      setDraggingCallout(null);
      return;
    }
    if (!draft) return;
    if (draft.type !== 'eraser') {
      const isTinyShape =
        (draft.type === 'arrow' || draft.type === 'rect' || draft.type === 'ellipse') &&
        Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) < 2;
      if (!isTinyShape) {
        onChangeElements([...elements, draft]);
      }
    }
    setDraft(null);
  };

  const renderElementSvg = (el) => {
    if (el.type === 'pen' || el.type === 'highlighter') {
      const pts = el.points || [];
      if (pts.length === 0) return null;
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
        />
      );
    }

    if (el.type === 'rect') {
      const x = Math.min(el.x1, el.x2);
      const y = Math.min(el.y1, el.y2);
      const w = Math.abs(el.x2 - el.x1);
      const h = Math.abs(el.y2 - el.y1);
      // Slight Excalidraw-style double organic hand-drawn stroke
      return (
        <g key={el.id} stroke={el.color || '#111111'} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x={x} y={y} width={w} height={h} rx={1.1} strokeWidth={el.widthMm || 0.65} opacity={0.9} />
          <rect
            x={x + 0.35}
            y={y - 0.25}
            width={w}
            height={h}
            rx={1.4}
            strokeWidth={(el.widthMm || 0.65) * 0.65}
            opacity={0.45}
          />
        </g>
      );
    }

    if (el.type === 'ellipse') {
      const cx = (el.x1 + el.x2) / 2;
      const cy = (el.y1 + el.y2) / 2;
      const rx = Math.abs(el.x2 - el.x1) / 2;
      const ry = Math.abs(el.y2 - el.y1) / 2;
      return (
        <g key={el.id} stroke={el.color || '#111111'} fill="none">
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} strokeWidth={el.widthMm || 0.65} opacity={0.9} />
          <ellipse
            cx={cx + 0.3}
            cy={cy - 0.2}
            rx={rx}
            ry={ry}
            strokeWidth={(el.widthMm || 0.65) * 0.6}
            opacity={0.4}
          />
        </g>
      );
    }

    if (el.type === 'arrow') {
      const dx = el.x2 - el.x1;
      const dy = el.y2 - el.y1;
      const angle = Math.atan2(dy, dx);
      const headLen = Math.max(3.2, Math.min(6.5, Math.hypot(dx, dy) * 0.22));
      const ax1 = el.x2 - headLen * Math.cos(angle - Math.PI / 6);
      const ay1 = el.y2 - headLen * Math.sin(angle - Math.PI / 6);
      const ax2 = el.x2 - headLen * Math.cos(angle + Math.PI / 6);
      const ay2 = el.y2 - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g key={el.id} stroke={el.color || '#111111'} fill="none" strokeWidth={el.widthMm || 0.65} strokeLinecap="round" strokeLinejoin="round">
          <path d={`M ${el.x1} ${el.y1} L ${el.x2} ${el.y2}`} />
          <path d={`M ${ax1} ${ay1} L ${el.x2} ${el.y2} L ${ax2} ${ay2}`} />
        </g>
      );
    }

    return null;
  };

  const callouts = pageElements.filter((el) => el.type === 'callout');

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: isInteractive ? 8 : 3,
        pointerEvents: isInteractive ? 'auto' : 'none',
        cursor:
          tool === 'eraser'
            ? 'not-allowed'
            : tool === 'callout'
              ? 'text'
              : isInteractive
                ? 'crosshair'
                : 'default'
      }}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${paperWidthMm} ${paperHeightMm}`}
        width="100%"
        height="100%"
        style={{ display: 'block', touchAction: isInteractive ? 'none' : 'auto' }}
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={handlePointerUp}
        onMouseLeave={handlePointerUp}
        onTouchStart={handlePointerDown}
        onTouchMove={handlePointerMove}
        onTouchEnd={handlePointerUp}
      >
        {pageElements.map(renderElementSvg)}
        {draft && draft.type !== 'eraser' && renderElementSvg(draft)}
      </svg>

      {/* Draggable & Inline-Editable Handwritten Callout Annotations */}
      {callouts.map((c) => {
        const isEditing = editingCalloutId === c.id;
        return (
          <div
            key={c.id}
            className={`paper-callout-box ${isEditing ? 'editing' : ''}`}
            style={{
              position: 'absolute',
              left: `${c.x * pxPerMm}px`,
              top: `${c.y * pxPerMm}px`,
              fontFamily: activeFontFamily,
              fontSize: `${Math.max(11, 4.4 * pxPerMm)}px`,
              color: c.color || '#111111',
              pointerEvents: 'auto'
            }}
            onMouseDown={(e) => {
              if (tool === 'eraser') {
                e.stopPropagation();
                removeElementById(c.id);
                return;
              }
              if (isEditing) return;
              e.stopPropagation();
              const [mx, my] = getMmPos(e);
              setDraggingCallout({ id: c.id, dx: mx - c.x, dy: my - c.y });
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setEditingCalloutId(c.id);
            }}
          >
            {isEditing ? (
              <input
                autoFocus
                className="paper-callout-input"
                value={c.text}
                maxLength={80}
                style={{ fontFamily: activeFontFamily, color: c.color || '#111111' }}
                onChange={(e) =>
                  onChangeElements(
                    elements.map((el) =>
                      el.id === c.id ? { ...el, text: sanitizePaperText(e.target.value, 80) } : el
                    )
                  )
                }
                onBlur={() => setEditingCalloutId(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') setEditingCalloutId(null);
                }}
              />
            ) : (
              <span>
                <OrganicText text={c.text || 'Note'} lineIndex={pageIndex + 100} pxPerMm={pxPerMm} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

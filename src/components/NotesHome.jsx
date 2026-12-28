import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  LayoutGrid,
  List,
  Trash2,
  Sparkles,
  FileText,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { PAPER_PRESETS } from '../lib/paperPresets.js';

function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good Morning';
  if (hr < 18) return 'Good Afternoon';
  return 'Good Evening';
}

function formatNoteTimestamp(ts) {
  if (!ts) return 'Draft';
  try {
    return new Date(ts).toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return 'Saved';
  }
}

export function NotesHome({
  user,
  notes,
  onOpenNote,
  onCreateNewNote,
  onOpenSampleNote,
  onDeleteNote
}) {
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'grid'
  const [paperFilter, setPaperFilter] = useState('all'); // 'all' | 'yellow' | 'other'
  const [sortBy, setSortBy] = useState('newest'); // 'newest' | 'title'
  const [menuOpen, setMenuOpen] = useState(false);

  const firstName = user?.displayName?.split(' ')[0] || null;

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = [...notes];

    if (paperFilter === 'yellow') {
      list = list.filter((n) => PAPER_PRESETS[n.paperPreset]?.isYellowPad);
    } else if (paperFilter === 'other') {
      list = list.filter((n) => !PAPER_PRESETS[n.paperPreset]?.isYellowPad);
    }

    if (q) {
      list = list.filter(
        (n) =>
          (n.title || '').toLowerCase().includes(q) ||
          (n.subject || '').toLowerCase().includes(q) ||
          (n.content || '').toLowerCase().includes(q)
      );
    }

    if (sortBy === 'title') {
      list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else {
      list.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    }

    return list;
  }, [notes, search, paperFilter, sortBy]);

  return (
    <div className="apple-home-shell" onClick={() => menuOpen && setMenuOpen(false)}>
      {/* Greeting & Controls Header (NotePro / Apple Notes style) */}
      <div className="apple-home-header">
        <div>
          <div className="apple-home-kicker">
            {firstName ? `Hi, ${firstName}` : 'Welcome to Sulat'}
          </div>
          <h1 className="apple-home-greeting">{getGreeting()}</h1>
        </div>

        <div className="apple-home-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="apple-icon-btn"
            title={viewMode === 'list' ? 'Switch to Grid view' : 'Switch to List view'}
            aria-label="Toggle view mode"
            onClick={() => setViewMode((v) => (v === 'list' ? 'grid' : 'list'))}
          >
            {viewMode === 'list' ? <LayoutGrid size={15} /> : <List size={15} />}
          </button>

          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className={`apple-icon-btn ${menuOpen ? 'active' : ''}`}
              title="Sort and options"
              aria-label="More options"
              onClick={() => setMenuOpen((o) => !o)}
            >
              <SlidersHorizontal size={15} />
            </button>

            {menuOpen && (
              <div className="ios-popover-menu" role="menu">
                <button
                  type="button"
                  className="ios-popover-item"
                  onClick={() => {
                    setViewMode((v) => (v === 'list' ? 'grid' : 'list'));
                    setMenuOpen(false);
                  }}
                >
                  {viewMode === 'list' ? 'Grid view' : 'List view'}
                </button>
                <button
                  type="button"
                  className="ios-popover-item"
                  onClick={() => {
                    setSortBy((s) => (s === 'newest' ? 'title' : 'newest'));
                    setMenuOpen(false);
                  }}
                >
                  Sort by {sortBy === 'newest' ? 'Title (A–Z)' : 'Most Recent'}
                </button>
                <button
                  type="button"
                  className="ios-popover-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSampleNote();
                  }}
                >
                  Open Sample Lecture Note
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Apple Search Pill */}
      <div className="apple-search-wrap">
        <Search size={16} className="apple-search-icon" />
        <input
          id="notes-search-input"
          type="search"
          className="apple-search-input"
          placeholder="Search notes…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search && (
          <button
            type="button"
            className="apple-search-clear"
            aria-label="Clear search"
            onClick={() => setSearch('')}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {/* All Notes Section Header + Filter Pills */}
      <div className="apple-notes-section-head">
        <div className="apple-notes-heading">
          <span>All Notes</span>
          <span className="apple-notes-count">{filteredNotes.length}</span>
        </div>

        <div className="segmented" role="group" aria-label="Filter paper type">
          <button
            type="button"
            className={paperFilter === 'all' ? 'active' : ''}
            onClick={() => setPaperFilter('all')}
          >
            All
          </button>
          <button
            type="button"
            className={paperFilter === 'yellow' ? 'active' : ''}
            onClick={() => setPaperFilter('yellow')}
          >
            Yellow Pad
          </button>
          <button
            type="button"
            className={paperFilter === 'other' ? 'active' : ''}
            onClick={() => setPaperFilter('other')}
          >
            Other Pads
          </button>
        </div>
      </div>

      {/* Clean Apple Notes List / Grid OR Calm Empty State */}
      {filteredNotes.length === 0 ? (
        <div className="apple-empty-state">
          <div className="apple-empty-icon">
            <FileText size={24} strokeWidth={1.6} />
          </div>
          <div className="apple-empty-title">
            {search ? 'No matching notes' : 'No notes yet'}
          </div>
          <p className="apple-empty-sub">
            {search
              ? 'Try searching another title, subject, or keyword.'
              : 'Tap the + button below to create a handwritten note on realistic yellow pad or pad paper.'}
          </p>
          {!search && (
            <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" className="btn btn-primary" onClick={onCreateNewNote}>
                <Plus size={15} /> Create Note
              </button>
              <button type="button" className="btn" onClick={onOpenSampleNote}>
                <Sparkles size={14} /> Try Sample Lecture
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className={viewMode === 'grid' ? 'apple-notes-grid' : 'apple-notes-list'}>
          {filteredNotes.map((item) => {
            const preset = PAPER_PRESETS[item.paperPreset] || PAPER_PRESETS.yellow_legal;
            const snippet = (item.content || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, viewMode === 'grid' ? 110 : 140);

            return (
              <div
                key={item.id}
                className={`apple-note-card ${viewMode}`}
                role="button"
                tabIndex={0}
                onClick={() => onOpenNote(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenNote(item);
                  }
                }}
              >
                {viewMode === 'grid' && (
                  <div
                    className="apple-note-card-strip"
                    style={{ background: preset.isYellowPad ? '#F4E594' : '#F2F2F7' }}
                  />
                )}

                <div className="apple-note-card-body">
                  <div className="apple-note-card-top">
                    <div className="apple-note-card-title">
                      {item.title || 'Untitled Note'}
                    </div>
                    <button
                      type="button"
                      className="apple-note-delete-btn"
                      title="Delete note"
                      aria-label={`Delete ${item.title || 'note'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNote(item.id);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div className="apple-note-card-meta">
                    <span>{formatNoteTimestamp(item.updatedAt || item.createdAt)}</span>
                    <span>•</span>
                    <span>{preset.shortName}</span>
                    {item.subject && (
                      <>
                        <span>•</span>
                        <span>{item.subject}</span>
                      </>
                    )}
                  </div>

                  {snippet && <div className="apple-note-card-snippet">{snippet}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* iOS Floating Action Button (+) at bottom-right */}
      <button
        id="btn-fab-new-note"
        type="button"
        className="ios-fab"
        onClick={onCreateNewNote}
        title="Create new note"
        aria-label="Create new note"
      >
        <Plus size={26} strokeWidth={2.2} />
      </button>
    </div>
  );
}

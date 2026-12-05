import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { BookOpen, ChevronDown, ChevronRight, X } from 'lucide-react';
import { manualChapters } from './manualContent';
import { APP_VERSION } from '../version';
import { activeAnchor, modifierLabel, type Anchor } from './manualState';

interface ManualPanelProps {
  host: 'web' | 'vscode';
  /** Where the reader was last time (scroll position of the content). */
  initialScrollTop: number;
  onPositionChange: (scrollTop: number, anchorId: string | null) => void;
  onClose: () => void;
}

/** A heading counts as reached once it is this far below the top of the viewport. */
const SPY_OFFSET = 72;

/**
 * The manual, over the workspace: a chapter tree on the left, the documentation on the
 * right. The tree expands the chapter being read (or clicked) and highlights the current
 * chapter and section as you scroll. Narrow panels get a contents menu instead of the
 * tree. Closing keeps the reading position (the shell remembers it per document).
 */
export function ManualPanel({
  host,
  initialScrollTop,
  onPositionChange,
  onClose,
}: ManualPanelProps) {
  const chapters = useMemo(() => manualChapters({ host, mod: modifierLabel() }), [host]);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  /** A link was clicked: show it as current until the smooth scroll arrives. */
  const pendingRef = useRef<{ id: string; top: number } | null>(null);
  const timerRef = useRef<number | undefined>(undefined);

  const chapterOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const chapter of chapters) {
      map.set(chapter.id, chapter.id);
      for (const section of chapter.sections) map.set(section.id, chapter.id);
    }
    return map;
  }, [chapters]);

  const anchors = useCallback((): Anchor[] => {
    const scroller = scrollerRef.current;
    if (!scroller) return [];
    const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
    return Array.from(scroller.querySelectorAll<HTMLElement>('[data-anchor]')).map((el) => ({
      id: el.id,
      top: el.getBoundingClientRect().top - base,
    }));
  }, []);

  const update = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    const pending = pendingRef.current;
    if (pending && (Math.abs(scroller.scrollTop - pending.top) < 2 || atBottom)) {
      pendingRef.current = null;
    }
    const id =
      pendingRef.current?.id ?? activeAnchor(anchors(), scroller.scrollTop, SPY_OFFSET, atBottom);
    setActive(id);
    onPositionChange(scroller.scrollTop, id);
  }, [anchors, onPositionChange]);

  // Reopen where the reader left off.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = initialScrollTop;
    update();
    closeRef.current?.focus({ preventScroll: true });
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  // Coalesce scroll events (a short timer rather than an animation frame, which a hidden
  // page never runs).
  const onScroll = () => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(update, 16);
  };

  const goTo = (id: string) => {
    const scroller = scrollerRef.current;
    const target = anchors().find((a) => a.id === id);
    if (!scroller || !target) return;
    const top = Math.max(
      0,
      Math.min(target.top - 12, scroller.scrollHeight - scroller.clientHeight),
    );
    pendingRef.current = { id, top };
    setActive(id);
    setExpanded(chapterOf.get(id) ?? null);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = scroller.scrollTop;
    scroller.scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' });
    // Where smooth scrolling does not run (stalled or unsupported), jump instead.
    window.setTimeout(() => {
      if (pendingRef.current?.id === id && Math.abs(scroller.scrollTop - start) < 1) {
        scroller.scrollTop = top;
        update();
      }
    }, 400);
  };

  const activeChapter = active ? (chapterOf.get(active) ?? null) : null;
  // Scrolling into a chapter opens it; a clicked chapter stays open too.
  const isOpen = (chapterId: string) => chapterId === activeChapter || chapterId === expanded;

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Manual"
      onKeyDown={onKeyDown}
      className="@container absolute inset-0 z-30 flex bg-vf-surface text-vf-fg"
    >
      <nav
        aria-label="Manual contents"
        className="hidden @2xl:flex w-60 shrink-0 flex-col border-r border-vf-border bg-vf-toolbar"
      >
        <div className="h-10 shrink-0 px-3 flex items-center gap-2 border-b border-vf-border text-xs font-semibold text-vf-fg">
          <BookOpen className="w-3.5 h-3.5 text-vf-accent-text" />
          Manual
          <span className="ml-auto font-normal font-mono text-[11px] text-vf-subtle truncate">
            v{APP_VERSION}
          </span>
        </div>
        <ol className="flex-1 min-h-0 overflow-y-auto py-2 text-xs">
          {chapters.map((chapter, index) => {
            const open = isOpen(chapter.id);
            const current = activeChapter === chapter.id;
            return (
              <li key={chapter.id}>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-current={current && active === chapter.id ? 'location' : undefined}
                  onClick={() => goTo(chapter.id)}
                  className={`w-full flex items-center gap-1.5 px-3 py-1.5 text-left cursor-pointer transition-colors ${
                    current ? 'text-vf-accent-text font-semibold' : 'text-vf-fg hover:bg-vf-hover'
                  }`}
                >
                  {open ? (
                    <ChevronDown className="w-3 h-3 shrink-0 text-vf-subtle" />
                  ) : (
                    <ChevronRight className="w-3 h-3 shrink-0 text-vf-subtle" />
                  )}
                  <span className="tabular-nums text-vf-subtle w-4 shrink-0">{index + 1}</span>
                  <span className="truncate">{chapter.title}</span>
                </button>
                {open && (
                  <ol className="mb-1">
                    {chapter.sections.map((section) => {
                      const sectionCurrent = active === section.id;
                      return (
                        <li key={section.id}>
                          <button
                            type="button"
                            aria-current={sectionCurrent ? 'location' : undefined}
                            onClick={() => goTo(section.id)}
                            className={`w-full pl-12 pr-3 py-1 text-left border-l-2 cursor-pointer transition-colors truncate ${
                              sectionCurrent
                                ? 'border-vf-accent text-vf-accent-text font-medium bg-vf-accent/10'
                                : 'border-transparent text-vf-muted hover:text-vf-fg hover:bg-vf-hover'
                            }`}
                          >
                            {section.title}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="flex-1 min-w-0 flex flex-col">
        <div className="h-10 shrink-0 px-3 flex items-center justify-between gap-2 border-b border-vf-border bg-vf-toolbar">
          {/* Narrow panels: a contents menu instead of the tree. */}
          <label className="@2xl:hidden flex items-center gap-2 min-w-0 text-xs">
            <BookOpen className="w-3.5 h-3.5 shrink-0 text-vf-accent-text" />
            <span className="sr-only">Go to</span>
            <select
              value={active ?? ''}
              onChange={(e) => goTo(e.target.value)}
              className="min-w-0 max-w-full h-6 px-1 rounded border border-vf-control-border bg-vf-input text-vf-fg cursor-pointer"
            >
              {chapters.map((chapter, index) => (
                <optgroup key={chapter.id} label={`${index + 1}. ${chapter.title}`}>
                  <option value={chapter.id}>{chapter.title}</option>
                  {chapter.sections.map((section) => (
                    <option key={section.id} value={section.id}>
                      {'  '}
                      {section.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <span className="hidden @2xl:inline text-xs text-vf-muted truncate">
            {chapters.find((c) => c.id === activeChapter)?.title}
          </span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            title="Close the manual (Esc). It reopens where you left off."
            aria-label="Close the manual"
            className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded text-vf-fg hover:bg-vf-hover cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden @md:inline">Close</span>
          </button>
        </div>

        <div
          ref={scrollerRef}
          onScroll={onScroll}
          // Wheel/touch input takes over from a link's smooth scroll.
          onWheel={() => (pendingRef.current = null)}
          onTouchStart={() => (pendingRef.current = null)}
          tabIndex={-1}
          className="flex-1 min-h-0 overflow-y-auto focus:outline-none"
        >
          <article className="max-w-2xl mx-auto px-6 py-6 space-y-10 text-[13px]">
            {chapters.map((chapter, index) => (
              <section
                key={chapter.id}
                id={chapter.id}
                data-anchor="chapter"
                aria-labelledby={`${chapter.id}-title`}
                className="space-y-6 scroll-mt-3"
              >
                <header className="space-y-3">
                  <h2 id={`${chapter.id}-title`} className="text-lg font-semibold text-vf-fg">
                    <span className="text-vf-subtle tabular-nums mr-2">{index + 1}</span>
                    {chapter.title}
                  </h2>
                  {chapter.intro}
                </header>
                {chapter.sections.map((section) => (
                  <section
                    key={section.id}
                    id={section.id}
                    data-anchor="section"
                    aria-labelledby={`${section.id}-title`}
                    className="space-y-2.5"
                  >
                    <h3 id={`${section.id}-title`} className="text-sm font-semibold text-vf-fg">
                      {section.title}
                    </h3>
                    {section.body}
                  </section>
                ))}
              </section>
            ))}
            <p className="pt-6 border-t border-vf-border text-xs text-vf-subtle">
              VectorForge SVG Studio <span className="font-mono">v{APP_VERSION}</span>
            </p>
            {/* Room for the last section to scroll to the top. */}
            <div aria-hidden="true" className="h-[40vh]" />
          </article>
        </div>
      </div>
    </div>
  );
}

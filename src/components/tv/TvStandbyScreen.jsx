import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Calendar, Clock } from 'lucide-react';
import ewcLogo from '../../assets/ewc-logo.png';

const MEETINGS_PER_PAGE = 2;

function formatTime12Hour(rawTime) {
  if (!rawTime) return '';
  const text = String(rawTime).trim();
  if (!text) return '';
  return text.replace(
    /\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?!\s*(?:am|pm)\b)/gi,
    (_match, hourStr, minStr) => {
      const hour24 = Number(hourStr);
      const period = hour24 >= 12 ? 'PM' : 'AM';
      const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
      return `${hour12}:${minStr} ${period}`;
    }
  );
}

function formatEventDate(rawDate) {
  if (!rawDate) return '';
  const str = String(rawDate).trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!isoMatch) return str;
  const year = Number(isoMatch[1]);
  const month = Number(isoMatch[2]) - 1;
  const day = Number(isoMatch[3]);
  const localDate = new Date(year, month, day);
  if (Number.isNaN(localDate.getTime())) return str;
  return localDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function normalizeAnnouncementText(raw) {
  if (!raw) return '';
  let text = String(raw)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '• ')
    .replace(/<\s*(strong|b)\b[^>]*>/gi, '**')
    .replace(/<\/\s*(strong|b)\s*>/gi, '**')
    .replace(/<[^>]+>/g, '');

  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");

  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function renderInlineFormatting(line) {
  const parts = String(line).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderFormattedBlocks(rawBody) {
  const normalized = normalizeAnnouncementText(rawBody);
  if (!normalized) return null;

  const lines = normalized.split('\n');
  const blocks = [];
  let listItems = [];
  let listType = null;

  const flushList = () => {
    if (listItems.length === 0) return;
    if (listType === 'ol') {
      blocks.push(
        <ol
          key={`ol-${blocks.length}`}
          className="list-decimal list-outside pl-7 space-y-2 text-slate-100/95"
        >
          {listItems.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineFormatting(item)}
            </li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="space-y-2 text-slate-100/95">
          {listItems.map((item, idx) => (
            <li key={idx} className="flex items-start gap-3 leading-relaxed">
              <span className="text-ewc-mint font-black mt-0.5 shrink-0">•</span>
              <span>{renderInlineFormatting(item)}</span>
            </li>
          ))}
        </ul>
      );
    }
    listItems = [];
    listType = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const bulletMatch = /^[-*•]\s+(.*)$/.exec(trimmed);
    const orderedMatch = /^\d+[.)]\s+(.*)$/.exec(trimmed);

    if (bulletMatch) {
      if (listType === 'ol') flushList();
      listType = 'ul';
      listItems.push(bulletMatch[1]);
    } else if (orderedMatch) {
      if (listType === 'ul') flushList();
      listType = 'ol';
      listItems.push(orderedMatch[1]);
    } else {
      flushList();
      blocks.push(
        <p key={`p-${blocks.length}`} className="leading-relaxed text-slate-100/95">
          {renderInlineFormatting(trimmed)}
        </p>
      );
    }
  }

  flushList();
  return blocks;
}

function AnnouncementSlide({
  announcement,
  totalAnnouncements,
  onAdvance,
  onAutoScrollChange,
}) {
  const viewportRef = useRef(null);
  const contentRef = useRef(null);
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);

  const normalizedBody = normalizeAnnouncementText(announcement?.body);
  const isShortBody = normalizedBody.length > 0 && normalizedBody.length <= 240;

  useEffect(() => {
    onAutoScrollChange?.(isAutoScrolling);
  }, [isAutoScrolling, onAutoScrollChange]);

  useEffect(() => {
    const viewportEl = viewportRef.current;
    const contentEl = contentRef.current;
    if (!viewportEl || !contentEl) return;

    let cancelled = false;
    let rafId = null;
    let timeoutId = null;

    const resetAndRun = () => {
      if (cancelled) return;
      if (rafId) cancelAnimationFrame(rafId);
      if (timeoutId) clearTimeout(timeoutId);

      contentEl.style.transition = 'none';
      contentEl.style.transform = 'translateY(0px)';
      const overflowPx = Math.max(0, contentEl.scrollHeight - viewportEl.clientHeight);

      if (overflowPx <= 6) {
        setIsAutoScrolling(false);
        if (totalAnnouncements > 1) {
          timeoutId = setTimeout(() => {
            if (!cancelled) onAdvance?.();
          }, 12000);
        }
        return;
      }

      setIsAutoScrolling(true);
      const speedPxPerSec = 32;
      const runCycle = () => {
        if (cancelled) return;
        let currentOffset = 0;
        contentEl.style.transition = 'none';
        contentEl.style.transform = 'translateY(0px)';

        // Hold at top so people can read the beginning
        timeoutId = setTimeout(() => {
          if (cancelled) return;
          let lastTs = null;

          const step = (ts) => {
            if (cancelled) return;
            if (lastTs === null) lastTs = ts;
            const dt = (ts - lastTs) / 1000;
            lastTs = ts;

            const maxScroll = Math.max(0, contentEl.scrollHeight - viewportEl.clientHeight);
            currentOffset = Math.min(maxScroll, currentOffset + speedPxPerSec * dt);
            contentEl.style.transform = `translateY(-${currentOffset}px)`;

            if (currentOffset < maxScroll - 0.5) {
              rafId = requestAnimationFrame(step);
            } else {
              // Hold at bottom so people can read the ending
              timeoutId = setTimeout(() => {
                if (cancelled) return;
                if (totalAnnouncements > 1) {
                  onAdvance?.();
                } else {
                  contentEl.style.transition = 'transform 800ms ease-in-out';
                  contentEl.style.transform = 'translateY(0px)';
                  timeoutId = setTimeout(runCycle, 1200);
                }
              }, 4000);
            }
          };

          rafId = requestAnimationFrame(step);
        }, 4000);
      };

      runCycle();
    };

    const initTimer = setTimeout(resetAndRun, 120);
    window.addEventListener('resize', resetAndRun);

    return () => {
      cancelled = true;
      clearTimeout(initTimer);
      if (rafId) cancelAnimationFrame(rafId);
      if (timeoutId) clearTimeout(timeoutId);
      window.removeEventListener('resize', resetAndRun);
    };
  }, [announcement?.id, announcement?.body, announcement?.title, totalAnnouncements, onAdvance]);

  return (
    <div className="h-full flex flex-col min-h-0">
      <h3 className="text-2xl xl:text-4xl font-black text-white leading-tight mb-3 xl:mb-4 shrink-0">
        {announcement.title}
      </h3>

      <div ref={viewportRef} className="flex-1 overflow-hidden min-h-0 pr-1 relative">
        <div
          ref={contentRef}
          style={{ willChange: 'transform' }}
          className={`space-y-3 xl:space-y-4 ${
            isShortBody ? 'text-xl xl:text-2xl' : 'text-lg xl:text-2xl'
          }`}
        >
          {renderFormattedBlocks(announcement.body)}
        </div>
        {isAutoScrolling && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-ewc-dark/80 to-transparent" />
        )}
      </div>
    </div>
  );
}

export default function TvStandbyScreen({
  todaysMeetings = [],
  signage = { announcements: [], upcomingEvents: [] },
}) {
  const [clockState, setClockState] = useState({ dateStr: '', timeStr: '' });
  const [meetingPageIdx, setMeetingPageIdx] = useState(0);
  const [eventPageIdx, setEventPageIdx] = useState(0);
  const [annIdx, setAnnIdx] = useState(0);
  const [annAutoScrolling, setAnnAutoScrolling] = useState(false);

  // --- WALL TV LIVE CLOCK (12-HOUR AM/PM) ---
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockState({
        dateStr: now.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }),
        timeStr: now.toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
        }),
      });
    };
    updateClock();
    const timer = setInterval(updateClock, 15000);
    return () => clearInterval(timer);
  }, []);

  const hasTodaysMeetings = todaysMeetings.length > 0;
  const totalMeetingPages = Math.max(1, Math.ceil(todaysMeetings.length / MEETINGS_PER_PAGE));

  useEffect(() => {
    if (totalMeetingPages <= 1) {
      setMeetingPageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setMeetingPageIdx((prev) => (prev + 1) % totalMeetingPages);
    }, 8000);
    return () => clearInterval(timer);
  }, [totalMeetingPages]);

  const eventsPerPage = hasTodaysMeetings ? 3 : 4;
  const totalEventPages = Math.max(
    1,
    Math.ceil((signage.upcomingEvents?.length || 0) / eventsPerPage)
  );
  useEffect(() => {
    if (totalEventPages <= 1) {
      setEventPageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setEventPageIdx((prev) => (prev + 1) % totalEventPages);
    }, 10000);
    return () => clearInterval(timer);
  }, [totalEventPages]);

  const announcements = signage.announcements || [];
  const totalAnnouncements = announcements.length;

  useEffect(() => {
    if (annIdx >= totalAnnouncements) {
      setAnnIdx(0);
    }
  }, [annIdx, totalAnnouncements]);

  const handleAdvanceAnnouncement = useCallback(() => {
    if (totalAnnouncements <= 1) return;
    setAnnIdx((prev) => (prev + 1) % totalAnnouncements);
  }, [totalAnnouncements]);

  const hasSignage =
    (signage.upcomingEvents?.length || 0) > 0 || totalAnnouncements > 0;

  const visibleMeetings = todaysMeetings.slice(
    meetingPageIdx * MEETINGS_PER_PAGE,
    meetingPageIdx * MEETINGS_PER_PAGE + MEETINGS_PER_PAGE
  );
  const visibleEvents = (signage.upcomingEvents || []).slice(
    eventPageIdx * eventsPerPage,
    eventPageIdx * eventsPerPage + eventsPerPage
  );
  const activeAnnouncement = announcements[annIdx] || null;

  return (
    <motion.div
      key="tv-idle"
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.02 }}
      className="w-full h-full flex flex-col z-10 overflow-hidden"
    >
      {/* COMPACT SINGLE-ROW HEADER (Logo + Title Left • Date & Clock Right) */}
      <div className="px-6 xl:px-8 py-2.5 xl:py-3.5 bg-black/25 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3.5 min-w-0">
          <img
            src={ewcLogo}
            alt="East Whitby Co-op"
            className="w-9 h-9 xl:w-12 xl:h-12 object-contain drop-shadow-xl shrink-0"
          />
          <h1 className="text-xl xl:text-3xl font-extrabold tracking-tight text-white truncate">
            East Whitby Co-operative Homes
          </h1>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="flex items-center gap-2 text-xs xl:text-base font-semibold text-ewc-mint/90 whitespace-nowrap">
            <Calendar className="w-4 h-4 xl:w-5 xl:h-5 text-ewc-mint shrink-0" />
            <span>{clockState.dateStr}</span>
          </div>
          <div className="w-px h-5 bg-white/15" />
          <div className="flex items-center gap-2 text-xl xl:text-3xl font-black tracking-tight text-white tabular-nums whitespace-nowrap">
            <Clock className="w-5 h-5 xl:w-6 xl:h-6 text-ewc-mint shrink-0" />
            <span>{clockState.timeStr}</span>
          </div>
        </div>
      </div>

      {/* FULL-HEIGHT MAIN CONTENT GRID */}
      {hasSignage || hasTodaysMeetings ? (
        <div className="flex-1 grid grid-cols-12 px-6 xl:px-8 py-4 xl:py-5 gap-4 xl:gap-6 min-h-0 overflow-hidden">
          {/* LEFT SIDEBAR (4 COLS): TODAY IN BOARDROOM + UPCOMING EVENTS */}
          <div className="col-span-4 flex flex-col gap-3.5 xl:gap-4 min-h-0 overflow-hidden">
            {hasTodaysMeetings && (
              <div className="bg-ewc-mint/15 border border-ewc-mint/35 rounded-2xl p-3.5 xl:p-4 shrink-0 overflow-hidden">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h2 className="text-[11px] xl:text-xs font-black uppercase tracking-widest text-ewc-mint flex items-center gap-2">
                    <Calendar className="w-4 h-4 shrink-0" />
                    <span>Today in the Boardroom</span>
                  </h2>
                  {totalMeetingPages > 1 && (
                    <div className="flex items-center gap-1 shrink-0">
                      {Array.from({ length: totalMeetingPages }).map((_, idx) => (
                        <span
                          key={idx}
                          className={`h-1.5 rounded-full transition-all duration-300 ${
                            idx === meetingPageIdx ? 'w-4 bg-ewc-mint' : 'w-1.5 bg-white/25'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={`today-page-${meetingPageIdx}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0, transition: { duration: 0.3 } }}
                    exit={{ opacity: 0, y: -6, transition: { duration: 0.25 } }}
                    className="space-y-2"
                  >
                    {visibleMeetings.map((m) => (
                      <div
                        key={m.id}
                        className="bg-black/25 border border-white/10 rounded-xl px-3 py-2 flex flex-col gap-0.5"
                      >
                        <span className="text-[10px] xl:text-xs font-black uppercase tracking-wider text-ewc-mint truncate">
                          {m.committee}
                        </span>
                        <span className="text-sm xl:text-base font-bold text-white leading-snug truncate">
                          {m.title}
                        </span>
                      </div>
                    ))}
                  </motion.div>
                </AnimatePresence>
              </div>
            )}

            {/* UPCOMING EVENTS */}
            <div className="flex-1 min-h-0 bg-black/25 backdrop-blur-md border border-white/10 rounded-2xl p-4 xl:p-5 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
                <h2 className="text-xs xl:text-sm font-black uppercase tracking-widest text-ewc-mint flex items-center gap-2">
                  <Calendar className="w-4 h-4 shrink-0" />
                  <span>Upcoming Events</span>
                </h2>
                {totalEventPages > 1 && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {Array.from({ length: totalEventPages }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-1.5 rounded-full transition-all duration-300 ${
                          idx === eventPageIdx ? 'w-5 bg-ewc-mint' : 'w-1.5 bg-white/25'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 relative overflow-hidden min-h-0">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`ev-page-${eventPageIdx}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0, transition: { duration: 0.35 } }}
                    exit={{ opacity: 0, y: -10, transition: { duration: 0.25 } }}
                    className="space-y-2.5 xl:space-y-3"
                  >
                    {visibleEvents.length > 0 ? (
                      visibleEvents.map((ev) => {
                        const dateStr = formatEventDate(ev.date);
                        const timeStr = formatTime12Hour(ev.time);
                        return (
                          <div
                            key={ev.id}
                            className="bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 xl:px-4 xl:py-3.5"
                          >
                            <p className="text-[11px] xl:text-xs font-bold text-ewc-mint uppercase tracking-wider">
                              {dateStr}
                              {timeStr ? ` • ${timeStr}` : ''}
                            </p>
                            <p className="text-base xl:text-xl font-bold text-white leading-snug mt-0.5 line-clamp-2">
                              {ev.title}
                            </p>
                            {ev.location && (
                              <p className="text-xs xl:text-sm text-slate-300 mt-0.5 truncate">
                                {ev.location}
                              </p>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-sm xl:text-base text-slate-400 italic mt-2">
                        No upcoming scheduled events.
                      </p>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* RIGHT HERO COLUMN (8 COLS): FLATTENED FULL-HEIGHT ANNOUNCEMENTS */}
          <div className="col-span-8 bg-black/25 backdrop-blur-md border border-white/10 rounded-2xl p-5 xl:p-7 flex flex-col min-h-0 overflow-hidden">
            <div className="flex items-center justify-between gap-3 pb-3 mb-3 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <h2 className="text-xs xl:text-sm font-black uppercase tracking-widest text-ewc-mint shrink-0">
                  Community Announcements
                </h2>
                {activeAnnouncement?.committee && (
                  <span className="text-[10px] xl:text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-ewc-mint/20 text-ewc-mint truncate">
                    {activeAnnouncement.committee}
                  </span>
                )}
                {annAutoScrolling && (
                  <span className="text-[10px] xl:text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/10 text-slate-200 shrink-0">
                    Auto-scrolling
                  </span>
                )}
              </div>

              {totalAnnouncements > 1 && (
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-xs font-bold text-slate-300 tabular-nums">
                    {annIdx + 1} / {totalAnnouncements}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {announcements.map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-2 rounded-full transition-all duration-300 ${
                          idx === annIdx ? 'w-6 bg-ewc-mint' : 'w-2 bg-white/25'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 relative overflow-hidden min-h-0">
              <AnimatePresence mode="wait">
                {activeAnnouncement ? (
                  <motion.div
                    key={`ann-slide-${activeAnnouncement.id || annIdx}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0, transition: { duration: 0.35 } }}
                    exit={{ opacity: 0, y: -10, transition: { duration: 0.25 } }}
                    className="h-full"
                  >
                    <AnnouncementSlide
                      announcement={activeAnnouncement}
                      totalAnnouncements={totalAnnouncements}
                      onAdvance={handleAdvanceAnnouncement}
                      onAutoScrollChange={setAnnAutoScrolling}
                    />
                  </motion.div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center py-8 opacity-85">
                    <img
                      src={ewcLogo}
                      alt="East Whitby Co-op"
                      className="w-40 h-40 xl:w-48 xl:h-48 object-contain mb-4"
                    />
                    <p className="text-lg xl:text-xl text-slate-300">
                      Select a committee room on the boardroom touchscreen to start a meeting.
                    </p>
                  </div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-10">
          <img
            src={ewcLogo}
            alt="East Whitby Co-op"
            className="w-56 h-56 xl:w-72 xl:h-72 drop-shadow-2xl mb-6 object-contain"
          />
          <div className="h-1 w-32 bg-ewc-mint rounded-full mb-6" />
          <p className="text-xl xl:text-2xl text-slate-200 max-w-2xl">
            Select a committee room on the boardroom touchscreen to start a video conference.
          </p>
        </div>
      )}
    </motion.div>
  );
}

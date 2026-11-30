import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Calendar, Clock } from 'lucide-react';
import ewcLogo from '../../assets/ewc-logo.png';

const EVENTS_PER_PAGE = 3;
const ANNOUNCEMENTS_PER_PAGE = 2;

export default function TvStandbyScreen({
  todaysMeetings = [],
  signage = { announcements: [], upcomingEvents: [] },
}) {
  const [clockState, setClockState] = useState({ dateStr: '', timeStr: '' });
  const [eventPageIdx, setEventPageIdx] = useState(0);
  const [annPageIdx, setAnnPageIdx] = useState(0);

  // --- WALL TV LIVE CLOCK ---
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockState({
        dateStr: now.toLocaleDateString('en-CA', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        }),
        timeStr: now.toLocaleTimeString('en-CA', {
          hour: 'numeric',
          minute: '2-digit',
        }),
      });
    };
    updateClock();
    const timer = setInterval(updateClock, 15000);
    return () => clearInterval(timer);
  }, []);

  // --- AUTO-CYCLE UPCOMING EVENTS CAROUSEL (10s) ---
  const totalEventPages = Math.max(
    1,
    Math.ceil((signage.upcomingEvents?.length || 0) / EVENTS_PER_PAGE)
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

  // --- AUTO-CYCLE ANNOUNCEMENTS CAROUSEL (12s) ---
  const totalAnnPages = Math.max(
    1,
    Math.ceil((signage.announcements?.length || 0) / ANNOUNCEMENTS_PER_PAGE)
  );
  useEffect(() => {
    if (totalAnnPages <= 1) {
      setAnnPageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setAnnPageIdx((prev) => (prev + 1) % totalAnnPages);
    }, 12000);
    return () => clearInterval(timer);
  }, [totalAnnPages]);

  const hasSignage =
    (signage.upcomingEvents?.length || 0) > 0 || (signage.announcements?.length || 0) > 0;
  const hasTodaysMeetings = todaysMeetings.length > 0;

  const visibleEvents = (signage.upcomingEvents || []).slice(
    eventPageIdx * EVENTS_PER_PAGE,
    eventPageIdx * EVENTS_PER_PAGE + EVENTS_PER_PAGE
  );
  const visibleAnnouncements = (signage.announcements || []).slice(
    annPageIdx * ANNOUNCEMENTS_PER_PAGE,
    annPageIdx * ANNOUNCEMENTS_PER_PAGE + ANNOUNCEMENTS_PER_PAGE
  );

  return (
    <motion.div
      key="tv-idle"
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.02 }}
      className="w-full h-full flex flex-col justify-between z-10"
    >
      {/* TOP BRANDING HEADER */}
      <div className="px-10 pt-8 pb-5 border-b border-white/10 flex items-center justify-between gap-6 shrink-0">
        <div className="flex items-center gap-5 min-w-0">
          <img
            src={ewcLogo}
            alt="East Whitby Co-op"
            className="w-16 h-16 xl:w-20 xl:h-20 object-contain drop-shadow-2xl shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-3xl xl:text-5xl font-extrabold tracking-wide truncate">
              East Whitby Co-operative Homes
            </h1>
            <p className="text-sm xl:text-lg text-ewc-mint tracking-widest uppercase font-semibold mt-0.5">
              Boardroom Standby Display
            </p>
          </div>
        </div>
      </div>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col px-10 py-6 gap-5 min-h-0 overflow-hidden">
        {hasTodaysMeetings && (
          <div className="bg-ewc-mint/15 border border-ewc-mint/40 rounded-2xl px-6 py-4 flex items-center gap-5 shrink-0 overflow-hidden">
            <div className="flex items-center gap-2.5 text-ewc-mint font-black uppercase tracking-widest text-xs xl:text-sm shrink-0 border-r border-ewc-mint/30 pr-5">
              <Calendar className="w-5 h-5" />
              <span>Today in the Boardroom</span>
            </div>
            <div className="flex items-center gap-4 overflow-x-auto min-w-0">
              {todaysMeetings.map((m) => (
                <div
                  key={m.id}
                  className="bg-black/30 border border-white/15 rounded-xl px-4 py-2 flex items-center gap-3 shrink-0"
                >
                  <span className="text-xs font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-ewc-mint text-ewc-dark">
                    {m.committee}
                  </span>
                  <span className="text-base xl:text-lg font-bold text-white">{m.title}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {hasSignage ? (
          <div className="flex-1 grid grid-cols-12 gap-7 min-h-0 overflow-hidden">
            {/* UPCOMING EVENTS (AUTO-CYCLING 3 PER PAGE) */}
            <div className="col-span-5 bg-black/25 backdrop-blur-md border border-white/10 rounded-3xl p-7 flex flex-col min-h-0">
              <div className="flex items-center justify-between gap-3 mb-5 shrink-0">
                <h2 className="text-base xl:text-xl font-black uppercase tracking-widest text-ewc-mint flex items-center gap-2.5">
                  <Calendar className="w-5 h-5" /> Upcoming Events
                </h2>
                {totalEventPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    {Array.from({ length: totalEventPages }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-2 rounded-full transition-all duration-300 ${
                          idx === eventPageIdx ? 'w-6 bg-ewc-mint' : 'w-2 bg-white/25'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 relative overflow-hidden">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`ev-page-${eventPageIdx}`}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0, transition: { duration: 0.4 } }}
                    exit={{ opacity: 0, y: -12, transition: { duration: 0.3 } }}
                    className="space-y-4"
                  >
                    {visibleEvents.length > 0 ? (
                      visibleEvents.map((ev) => (
                        <div
                          key={ev.id}
                          className="bg-white/5 border border-white/10 rounded-2xl p-4 xl:p-5"
                        >
                          <p className="text-xs xl:text-sm font-bold text-ewc-mint uppercase tracking-wider">
                            {ev.date} {ev.time ? `• ${ev.time}` : ''}
                          </p>
                          <p className="text-xl xl:text-2xl font-bold text-white mt-1 leading-snug">
                            {ev.title}
                          </p>
                          {ev.location && (
                            <p className="text-sm xl:text-base text-slate-300 mt-1 truncate">
                              {ev.location}
                            </p>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="text-lg text-slate-400 italic mt-4">
                        No upcoming scheduled events.
                      </p>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* COMMUNITY ANNOUNCEMENTS (AUTO-CYCLING 2 PER PAGE) */}
            <div className="col-span-7 bg-black/25 backdrop-blur-md border border-white/10 rounded-3xl p-7 flex flex-col min-h-0">
              <div className="flex items-center justify-between gap-3 mb-5 shrink-0">
                <h2 className="text-base xl:text-xl font-black uppercase tracking-widest text-ewc-mint">
                  Community Announcements
                </h2>
                {totalAnnPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    {Array.from({ length: totalAnnPages }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-2 rounded-full transition-all duration-300 ${
                          idx === annPageIdx ? 'w-6 bg-ewc-mint' : 'w-2 bg-white/25'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 relative overflow-hidden">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`ann-page-${annPageIdx}`}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0, transition: { duration: 0.4 } }}
                    exit={{ opacity: 0, y: -12, transition: { duration: 0.3 } }}
                    className="space-y-4"
                  >
                    {visibleAnnouncements.length > 0 ? (
                      visibleAnnouncements.map((ann) => (
                        <div
                          key={ann.id}
                          className="bg-white/5 border border-white/10 rounded-2xl p-5 xl:p-6"
                        >
                          <div className="flex items-center justify-between gap-4 mb-2">
                            <p className="text-xl xl:text-2xl font-bold text-white leading-snug">
                              {ann.title}
                            </p>
                            <span className="text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-ewc-mint/20 text-ewc-mint shrink-0">
                              {ann.committee}
                            </span>
                          </div>
                          <p className="text-base xl:text-lg text-slate-300 leading-relaxed line-clamp-3">
                            {ann.body}
                          </p>
                        </div>
                      ))
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center py-8 opacity-85">
                        <img
                          src={ewcLogo}
                          alt="East Whitby Co-op"
                          className="w-44 h-44 object-contain mb-4"
                        />
                        <p className="text-xl text-slate-300">
                          Select a committee room on the boardroom touchscreen to start a meeting.
                        </p>
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center">
            <img
              src={ewcLogo}
              alt="East Whitby Co-op"
              className="w-64 h-64 xl:w-80 xl:h-80 drop-shadow-2xl mb-6 object-contain"
            />
            <div className="h-1 w-32 bg-ewc-mint rounded-full mb-6" />
            <p className="text-xl xl:text-2xl text-slate-200 max-w-2xl">
              Select a committee room on the boardroom touchscreen to start a video conference.
            </p>
          </div>
        )}
      </div>

      {/* CLEAN 2-SIDED BOTTOM BAR (Date Left • Clock Right) */}
      <div className="px-10 py-4 bg-black/35 backdrop-blur-md border-t border-white/10 flex items-center justify-between gap-6 shrink-0">
        <div className="flex items-center gap-3 text-slate-200 text-lg xl:text-2xl font-semibold whitespace-nowrap">
          <Calendar className="w-5 h-5 text-ewc-mint shrink-0" />
          <span>{clockState.dateStr}</span>
        </div>

        <div className="flex items-center gap-3 text-white text-2xl xl:text-4xl font-black tracking-tight tabular-nums whitespace-nowrap">
          <Clock className="w-6 h-6 text-ewc-mint shrink-0" />
          <span>{clockState.timeStr}</span>
        </div>
      </div>
    </motion.div>
  );
}

import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";

// ============================================================================
// 1. TYPES & WORKSPACE SCHEMA
// ============================================================================
export interface SubjectItem {
  name: string;
  importance?: number;
}

export type TimetableEntryType = "Class" | "Club" | "Meeting";
export type TimetableScope = "recurring" | "this_week";

export interface TimetableSlot {
  id: string;
  title: string;
  entryType?: TimetableEntryType;
  scope?: TimetableScope;
  weekKey?: string;
  day: number; // 1=Mon..6=Sat, 0=Sun
  period: number; // 1..10
  startTime: string;
  endTime: string;
  room: string;
  importance?: number;
}

export type EventCategory = "Exam" | "Homework" | "Project" | "General";

export interface DeadlineEvent {
  id: string;
  title: string;
  category: EventCategory;
  date: string;
  time: string;
  subject: string;
  slotIds?: string[];
  periodLabel?: string;
  description: string;
  weightPct?: string;
  gradeScore?: string;
  completed?: boolean;
}

export type RoutineSector = "Academic" | "Personal";
export type RoutineEnergy = "high" | "low";
export type RecurrenceType = "daily" | "interval_days" | "interval_weeks" | "weekly_days";

export interface RoutineItem {
  id: string;
  title: string;
  sector: RoutineSector;
  subject: string;
  timeOfDay: string;
  energy: RoutineEnergy;
  recurrenceType: RecurrenceType;
  intervalValue: number;
  daysOfWeek: number[];
  weekIntervalDays: number[];
  baseDate: string;
  completedDates: string[];
  skippedDates: string[];
}

export interface NoteItem {
  id: string;
  text: string;
  category: string;
  subject: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface TermItem {
  id: string;
  name: string;
  timetable: TimetableSlot[];
  subjects: SubjectItem[];
}

export interface QuickLinkItem {
  id: string;
  label: string;
  url: string;
  tone: "rose" | "amber" | "sky";
}

export interface WorkspaceState {
  lastUpdated: number;
  lastWeekKey: string;
  timetableLocked: boolean;
  activeTermId: string;
  terms: TermItem[];
  subjects: SubjectItem[];
  timetable: TimetableSlot[];
  homeworkChecks: Record<string, string[]>;
  events: DeadlineEvent[];
  routines: RoutineItem[];
  notes: NoteItem[];
  quickLinks: QuickLinkItem[];
  wellness: {
    morningRoutineMins: number;
    sleepTargetHours: number;
  };
}

interface ToastItem {
  id: string;
  message: string;
  tone: "info" | "success" | "error";
}

type NavTabId = "dashboard" | "timetable" | "calendar" | "routines" | "notes";

declare global {
  interface Window {
    FIREBASE_IMPORTS?: {
      initializeApp: (config: Record<string, unknown>, name?: string) => unknown;
      getApps?: () => unknown[];
      getAuth: (app: unknown) => unknown;
      signInAnonymously: (auth: unknown) => Promise<unknown>;
      signInWithCustomToken: (auth: unknown, token: string) => Promise<unknown>;
      onAuthStateChanged: (auth: unknown, cb: (user: { uid: string } | null) => void) => () => void;
      getFirestore: (app: unknown) => unknown;
      doc: (db: unknown, ...segments: string[]) => unknown;
      getDoc?: (ref: unknown) => Promise<{ exists: () => boolean; data: () => { workspaceJson?: string } | undefined }>;
      setDoc: (ref: unknown, data: unknown) => Promise<void>;
      onSnapshot: (
        ref: unknown,
        onNext: (snap: { exists: () => boolean; data: () => { workspaceJson?: string } | undefined }) => void,
        onError?: (err: unknown) => void
      ) => () => void;
    };
    __firebase_config?: Record<string, unknown>;
    __initial_auth_token?: string;
    __app_id?: string;
  }
}

// ============================================================================
// 2. CONSTANTS & PRIORITY HEATMAP SCALE
// ============================================================================
const OWNER_WORKSPACE_ID = "HERMES-OWNER-PRIMARY";
const APP_ID = typeof window !== "undefined" && window.__app_id ? window.__app_id : "mbm-assistant-pwa";
const DEFAULT_FIREBASE_CONFIG: Record<string, unknown> = {
  apiKey: "AIzaSyDclCjEo4haY4JWHU2XCzCq1xoFxEy11dM",
  authDomain: "mbm-assistant.firebaseapp.com",
  projectId: "mbm-assistant",
  storageBucket: "mbm-assistant.firebasestorage.app",
  messagingSenderId: "940429436091",
  appId: "1:940429436091:web:4c80a12e5327b84209f59e",
  measurementId: "G-S0G5EVHF6F",
};

const LOCAL_STORAGE_KEY = "hermes_owner_workspace_v3";
const LOCAL_THEME_STORAGE = "hermes_theme_v3";

const WEEKDAYS_MON_SUN = [
  { day: 1, label: "Monday", short: "MON", isWeekend: false },
  { day: 2, label: "Tuesday", short: "TUE", isWeekend: false },
  { day: 3, label: "Wednesday", short: "WED", isWeekend: false },
  { day: 4, label: "Thursday", short: "THU", isWeekend: false },
  { day: 5, label: "Friday", short: "FRI", isWeekend: false },
  { day: 6, label: "Saturday", short: "SAT", isWeekend: true },
  { day: 0, label: "Sunday", short: "SUN", isWeekend: true },
];

const WEEKDAYS_SUN_SAT = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const PERIOD_SLOTS = [
  { period: 1, startTime: "08:00", endTime: "08:40" },
  { period: 2, startTime: "08:45", endTime: "09:25" },
  { period: 3, startTime: "09:30", endTime: "10:10" },
  { period: 4, startTime: "10:15", endTime: "10:55" },
  { period: 5, startTime: "11:00", endTime: "11:40" },
  { period: 6, startTime: "12:20", endTime: "13:00" },
  { period: 7, startTime: "13:05", endTime: "13:45" },
  { period: 8, startTime: "13:50", endTime: "14:30" },
  { period: 9, startTime: "14:35", endTime: "15:15" },
  { period: 10, startTime: "15:20", endTime: "16:00" },
];

const DEFAULT_QUICK_LINKS: QuickLinkItem[] = [
  { id: "ql-papa", label: "PAPACAMBRIDGE (AS & A LEVELS)", url: "https://pastpapers.papacambridge.com/", tone: "rose" },
  { id: "ql-quiz", label: "QUIZLET (KOREAN)", url: "https://quizlet.com/", tone: "amber" },
  { id: "ql-mail", label: "GMAIL", url: "https://mail.google.com/", tone: "sky" },
];

const IMPORTANCE_SCALE: Record<number, { level: number; label: string; short: string; bg: string; border: string; text: string; subtext: string; pillBg: string }> = {
  1: { level: 1, label: "LVL 1 • EASIEST", short: "1 • EASIEST", bg: "#fef9c3", border: "#eab308", text: "#422006", subtext: "rgba(66,32,6,0.78)", pillBg: "rgba(66,32,6,0.12)" },
  2: { level: 2, label: "LVL 2 • LIGHT", short: "2 • LIGHT", bg: "#fde047", border: "#ca8a04", text: "#422006", subtext: "rgba(66,32,6,0.80)", pillBg: "rgba(66,32,6,0.14)" },
  3: { level: 3, label: "LVL 3 • MODERATE", short: "3 • MOD", bg: "#fb923c", border: "#ea580c", text: "#1c0a00", subtext: "rgba(28,10,0,0.80)", pillBg: "rgba(28,10,0,0.14)" },
  4: { level: 4, label: "LVL 4 • HIGH", short: "4 • HIGH", bg: "#ef4444", border: "#b91c1c", text: "#ffffff", subtext: "rgba(255,255,255,0.88)", pillBg: "rgba(0,0,0,0.30)" },
  5: { level: 5, label: "LVL 5 • CRITICAL", short: "5 • MAX", bg: "#b91c1c", border: "#fca5a5", text: "#ffffff", subtext: "rgba(255,255,255,0.90)", pillBg: "rgba(0,0,0,0.38)" },
};

function getImportanceStyle(level: number) {
  return IMPORTANCE_SCALE[Math.min(5, Math.max(1, Math.round(Number(level) || 3)))];
}

function pad2(n: number): string { return String(n).padStart(2, "0"); }
function toLocalISODate(date: Date): string { return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`; }
function getWeekStartISO(refDate: Date): string {
  const curDay = refDate.getDay();
  const mondayOffset = curDay === 0 ? -6 : 1 - curDay;
  return toLocalISODate(new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + mondayOffset));
}

export function getEmptyWorkspace(): WorkspaceState {
  return {
    lastUpdated: 0,
    lastWeekKey: getWeekStartISO(new Date()),
    timetableLocked: true,
    activeTermId: "term-1",
    terms: [{ id: "term-1", name: "CURRENT TERM", timetable: [], subjects: [] }],
    subjects: [],
    timetable: [],
    homeworkChecks: {},
    events: [],
    routines: [],
    notes: [],
    quickLinks: DEFAULT_QUICK_LINKS,
    wellness: { morningRoutineMins: 60, sleepTargetHours: 8 },
  };
}

function normalizeWorkspace(raw: unknown): WorkspaceState {
  const empty = getEmptyWorkspace();
  if (!raw || typeof raw !== "object") return empty;
  const r = raw as Partial<WorkspaceState>;
  const baseTimetable = Array.isArray(r.timetable) ? r.timetable : [];
  const baseSubjects = Array.isArray(r.subjects) ? r.subjects : [];
  const terms = Array.isArray(r.terms) && r.terms.length > 0 ? r.terms : [{ id: "term-1", name: "CURRENT TERM", timetable: baseTimetable, subjects: baseSubjects }];
  return {
    lastUpdated: typeof r.lastUpdated === "number" ? r.lastUpdated : 0,
    lastWeekKey: r.lastWeekKey || getWeekStartISO(new Date()),
    timetableLocked: typeof r.timetableLocked === "boolean" ? r.timetableLocked : true,
    activeTermId: r.activeTermId || terms[0].id,
    terms,
    subjects: baseSubjects,
    timetable: baseTimetable,
    homeworkChecks: r.homeworkChecks && typeof r.homeworkChecks === "object" ? r.homeworkChecks : {},
    events: Array.isArray(r.events) ? r.events : [],
    routines: Array.isArray(r.routines) ? r.routines : [],
    notes: Array.isArray(r.notes) ? r.notes : [],
    quickLinks: Array.isArray(r.quickLinks) && r.quickLinks.length > 0 ? r.quickLinks : DEFAULT_QUICK_LINKS,
    wellness: {
      morningRoutineMins: Math.max(15, Number(r.wellness?.morningRoutineMins ?? 60)),
      sleepTargetHours: Number(r.wellness?.sleepTargetHours ?? 8),
    },
  };
}

// ============================================================================
// 3. INLINE SVG ICONS & LIQUID UI PRIMITIVES
// ============================================================================
function SvgIcon({ name, size = 16, className = "" }: { name: string; size?: number; className?: string }) {
  const props: React.SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    className: `inline-block shrink-0 ${className}`,
    "aria-hidden": true,
  };
  switch (name) {
    case "compass": return <svg {...props}><circle cx="12" cy="12" r="10" /><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" /></svg>;
    case "grid": return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /></svg>;
    case "calendar": return <svg {...props}><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>;
    case "checkSquare": return <svg {...props}><polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>;
    case "fileText": return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>;
    case "sun": return <svg {...props}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></svg>;
    case "moon": return <svg {...props}><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></svg>;
    case "zap": return <svg {...props}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>;
    case "sparkles": return <svg {...props}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" /></svg>;
    case "bookOpen": return <svg {...props}><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></svg>;
    case "mail": return <svg {...props}><rect x="2" y="4" width="20" height="16" rx="2" /><polyline points="22,6 12,13 2,6" /></svg>;
    case "externalLink": return <svg {...props}><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>;
    case "fastForward": return <svg {...props}><polygon points="13 19 22 12 13 5 13 19" /><polygon points="2 19 11 12 2 5 2 19" /></svg>;
    case "trash2": return <svg {...props}><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>;
    case "plus": return <svg {...props}><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>;
    case "x": return <svg {...props}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>;
    case "check": return <svg {...props}><polyline points="20 6 9 17 4 12" /></svg>;
    case "chevronLeft": return <svg {...props}><polyline points="15 18 9 12 15 6" /></svg>;
    case "chevronRight": return <svg {...props}><polyline points="9 18 15 12 9 6" /></svg>;
    case "lock": return <svg {...props}><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>;
    case "unlock": return <svg {...props}><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 9.9-1" /></svg>;
    case "copy": return <svg {...props}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
    case "alertTriangle": return <svg {...props}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>;
    case "code": return <svg {...props}><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg>;
    case "download": return <svg {...props}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>;
    case "edit": return <svg {...props}><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>;
    case "pin": return <svg {...props}><path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /></svg>;
    case "layers": return <svg {...props}><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>;
    case "refresh": return <svg {...props}><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></svg>;
    default: return null;
  }
}

interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
  icon?: string;
  mobileLabel?: string;
  tintClass?: string;
  lightActiveText?: string;
}

function LiquidSegmentGroup<T extends string | number>({
  options,
  value,
  onChange,
  isDark,
  className = "",
  buttonClassName = "",
  renderLabel,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (val: T) => void;
  isDark: boolean;
  className?: string;
  buttonClassName?: string;
  renderLabel?: (opt: SegmentOption<T>, active: boolean) => React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const prevValueRef = useRef<T>(value);
  const [indicator, setIndicator] = useState({ left: 0, top: 0, width: 0, height: 0, ready: false });
  const [flowing, setFlowing] = useState(false);

  const measure = useCallback(() => {
    const activeBtn = btnRefs.current.get(value);
    if (!containerRef.current || !activeBtn) return;
    setIndicator({ left: activeBtn.offsetLeft, top: activeBtn.offsetTop, width: activeBtn.offsetWidth, height: activeBtn.offsetHeight, ready: true });
  }, [value]);

  useLayoutEffect(() => { measure(); }, [measure, options.length]);

  useEffect(() => {
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      setFlowing(true);
      const t = setTimeout(() => setFlowing(false), 260);
      return () => clearTimeout(t);
    }
  }, [value]);

  useEffect(() => {
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => requestAnimationFrame(measure)) : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);
    btnRefs.current.forEach((btn) => { if (ro && btn) ro.observe(btn); });
    if (document.fonts?.ready) document.fonts.ready.then(measure);
    window.addEventListener("resize", measure);
    return () => { ro?.disconnect(); window.removeEventListener("resize", measure); };
  }, [measure, options.length]);

  const activeOpt = options.find((o) => o.value === value);
  const activeTint = activeOpt?.tintClass || (isDark ? "bg-gradient-to-b from-white/25 via-white/15 to-white/10 border-white/30 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45),0_4px_20px_rgba(56,189,248,0.22)]" : "bg-gradient-to-b from-zinc-900 to-zinc-800 border-zinc-950");

  return (
    <div ref={containerRef} className={`relative p-1 rounded-xl border backdrop-blur-md ${isDark ? "bg-white/[0.04] border-white/[0.1]" : "bg-white/60 border-zinc-900/10"} ${className}`}>
      {indicator.ready && (
        <div
          aria-hidden="true"
          className={`absolute rounded-lg border pointer-events-none z-0 ${activeTint}`}
          style={{
            left: indicator.left,
            top: indicator.top,
            width: indicator.width,
            height: indicator.height,
            transform: flowing ? "scaleX(1.07) scaleY(0.91)" : "scale(1)",
            transition: "left 380ms cubic-bezier(0.22, 1.18, 0.36, 1), top 380ms cubic-bezier(0.22, 1.18, 0.36, 1), width 380ms cubic-bezier(0.22, 1.12, 0.36, 1), height 380ms cubic-bezier(0.22, 1.12, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      )}
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            ref={(el) => { if (el) btnRefs.current.set(opt.value, el); else btnRefs.current.delete(opt.value); }}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 rounded-lg transition-colors duration-200 min-h-[38px] ${buttonClassName} ${
              active ? (isDark ? "text-white font-bold" : opt.lightActiveText || "text-white font-bold") : isDark ? "text-zinc-400 hover:text-zinc-100" : "text-zinc-600 hover:text-zinc-950"
            }`}
          >
            {renderLabel ? renderLabel(opt, active) : opt.label}
          </button>
        );
      })}
    </div>
  );
}

function CursorAmbientGlow({ isDark }: { isDark: boolean }) {
  const glowRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.35;
    let curX = targetX;
    let curY = targetY;
    let rafId: number | null = null;
    const onPointer = (e: PointerEvent) => { targetX = e.clientX; targetY = e.clientY; };
    const tick = () => {
      curX += (targetX - curX) * 0.14;
      curY += (targetY - curY) * 0.14;
      if (glowRef.current) glowRef.current.style.transform = `translate3d(${curX - 310}px, ${curY - 310}px, 0)`;
      rafId = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });
    rafId = requestAnimationFrame(tick);
    return () => { window.removeEventListener("pointermove", onPointer); window.removeEventListener("pointerdown", onPointer); if (rafId !== null) cancelAnimationFrame(rafId); };
  }, []);

  return (
    <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
      <div className={`absolute -top-40 -left-32 w-[620px] h-[620px] rounded-full blur-[130px] ${isDark ? "bg-sky-500/25" : "bg-sky-400/30"}`} />
      <div className={`absolute top-1/3 -right-40 w-[580px] h-[580px] rounded-full blur-[140px] ${isDark ? "bg-fuchsia-500/20" : "bg-amber-400/25"}`} />
      <div className={`absolute -bottom-44 left-1/3 w-[620px] h-[620px] rounded-full blur-[140px] ${isDark ? "bg-emerald-500/18" : "bg-indigo-400/25"}`} />
      <div
        ref={glowRef}
        className="absolute top-0 left-0 w-[620px] h-[620px] rounded-full will-change-transform"
        style={{
          background: isDark
            ? "radial-gradient(circle, rgba(56,189,248,0.42) 0%, rgba(168,85,247,0.26) 36%, rgba(244,63,94,0.14) 60%, transparent 74%)"
            : "radial-gradient(circle, rgba(59,130,246,0.34) 0%, rgba(168,85,247,0.20) 40%, rgba(245,158,11,0.12) 62%, transparent 75%)",
          filter: "blur(55px)",
        }}
      />
    </div>
  );
}

function StarfieldConstellationCanvas({ isDark }: { isDark: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      width = window.innerWidth; height = window.innerHeight;
      canvas.width = Math.floor(width * dpr); canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const dotCount = Math.min(200, Math.max(120, Math.floor((width * height) / 8500)));
    const dots = Array.from({ length: dotCount }, () => ({
      x: Math.random() * width, y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.55, vy: (Math.random() - 0.5) * 0.55,
      r: 1.0 + Math.random() * 1.6, phase: Math.random() * Math.PI * 2,
      inCutZone: false, magnetized: false,
    }));
    const mouse = { x: width * 0.5, y: height * 0.5, active: false };
    const onPointerMove = (e: PointerEvent) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; };
    const onPointerLeave = () => { mouse.active = false; };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true });
    window.addEventListener("resize", resize);
    const linkDist = 110; const cutRadius = 135; const magnetRadius = 175;
    let rafId: number | null = null; let frame = 0;
    const render = () => {
      frame++; ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < dots.length; i++) {
        const p = dots[i]; p.inCutZone = false; p.magnetized = false;
        if (mouse.active) {
          const dx = mouse.x - p.x; const dy = mouse.y - p.y; const dist = Math.hypot(dx, dy);
          if (dist < cutRadius) p.inCutZone = true;
          if (dist < magnetRadius && dist > 6) {
            p.magnetized = true;
            const force = (1 - dist / magnetRadius) * 0.42;
            p.vx += (dx / dist) * force + (-dy / dist) * 0.08;
            p.vy += (dy / dist) * force + (dx / dist) * 0.08;
          }
        }
        const speed = Math.hypot(p.vx, p.vy);
        if (speed > 2.4) { p.vx = (p.vx / speed) * 2.4; p.vy = (p.vy / speed) * 2.4; }
        if (!p.magnetized && speed > 0.65) { p.vx *= 0.985; p.vy *= 0.985; }
        p.x += p.vx; p.y += p.vy;
        if (p.x < -10) p.x = width + 10; else if (p.x > width + 10) p.x = -10;
        if (p.y < -10) p.y = height + 10; else if (p.y > height + 10) p.y = -10;
      }
      ctx.lineWidth = 0.85;
      for (let i = 0; i < dots.length; i++) {
        const a = dots[i]; if (a.inCutZone) continue;
        for (let j = i + 1; j < dots.length; j++) {
          const b = dots[j]; if (b.inCutZone) continue;
          const dx = a.x - b.x; const dy = a.y - b.y;
          if (Math.abs(dx) > linkDist || Math.abs(dy) > linkDist) continue;
          const dist = Math.hypot(dx, dy); if (dist > linkDist) continue;
          if (mouse.active) {
            const mx = (a.x + b.x) * 0.5 - mouse.x; const my = (a.y + b.y) * 0.5 - mouse.y;
            if (mx * mx + my * my < cutRadius * cutRadius) continue;
          }
          const alpha = (1 - dist / linkDist) * (isDark ? 0.34 : 0.24);
          ctx.strokeStyle = isDark ? `rgba(148,210,255,${alpha.toFixed(3)})` : `rgba(51,65,85,${alpha.toFixed(3)})`;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      for (let i = 0; i < dots.length; i++) {
        const p = dots[i]; const twinkle = 0.6 + 0.4 * Math.sin(frame * 0.03 + p.phase);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.magnetized ? p.r * 1.35 : p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.magnetized
          ? (isDark ? `rgba(56,189,248,${(0.85 * twinkle).toFixed(2)})` : `rgba(37,99,235,${(0.85 * twinkle).toFixed(2)})`)
          : (isDark ? `rgba(226,232,240,${(0.72 * twinkle).toFixed(2)})` : `rgba(30,41,59,${(0.55 * twinkle).toFixed(2)})`);
        ctx.fill();
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => { if (rafId !== null) cancelAnimationFrame(rafId); window.removeEventListener("pointermove", onPointerMove); window.removeEventListener("pointerdown", onPointerMove); window.removeEventListener("pointerleave", onPointerLeave); window.removeEventListener("resize", resize); };
  }, [isDark]);
  return <canvas ref={canvasRef} className="fixed inset-0 pointer-events-none z-0" />;
}

// ============================================================================
// 4. DATE, PRIORITY, FUSION & AUDIO HELPERS
// ============================================================================
function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = (dateStr || "1970-01-01").split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}
function parseLocalDateTime(dateStr: string, timeStr = "09:00"): Date {
  const [y, m, d] = (dateStr || "1970-01-01").split("-").map(Number);
  const [hh, mm] = (timeStr || "09:00").split(":").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
}
function addDays(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta, date.getHours(), date.getMinutes(), 0, 0);
}
function diffDays(baseDateStr: string, targetDateStr: string): number {
  const [by, bm, bd] = baseDateStr.split("-").map(Number);
  const [ty, tm, td] = targetDateStr.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(by, bm - 1, bd)) / 86400000);
}
function getSundayWeekDiff(baseDateStr: string, targetDateStr: string): number {
  const b = parseLocalDate(baseDateStr);
  const t = parseLocalDate(targetDateStr);
  return Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate() - t.getDay()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate() - b.getDay())) / (7 * 86400000));
}
function getWeekDateForDayNumber(dayNum: number, refDate: Date): string {
  const curDay = refDate.getDay();
  const mondayOffset = curDay === 0 ? -6 : 1 - curDay;
  const offsetFromMonday = dayNum === 0 ? 6 : dayNum - 1;
  return toLocalISODate(new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + mondayOffset + offsetFromMonday));
}
function formatMinutesToHHMM(totalMinutes: number): string {
  const norm = ((totalMinutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(norm / 60))}:${pad2(norm % 60)}`;
}
function parseTimeMinutes(timeStr?: string): number | null {
  if (!timeStr || !timeStr.includes(":")) return null;
  const [hh, mm] = timeStr.split(":").map(Number);
  return Number.isNaN(hh) || Number.isNaN(mm) ? null : hh * 60 + mm;
}

export function isRoutineDueOnDate(routine: RoutineItem, targetDateStr: string): boolean {
  if (!routine) return false;
  if (Array.isArray(routine.skippedDates) && routine.skippedDates.includes(targetDateStr)) return false;
  if (routine.baseDate && targetDateStr < routine.baseDate) return false;
  const targetWeekday = parseLocalDate(targetDateStr).getDay();
  switch (routine.recurrenceType) {
    case "daily": return true;
    case "interval_days": {
      const n = Math.max(1, Number(routine.intervalValue) || 1);
      const d = diffDays(routine.baseDate || targetDateStr, targetDateStr);
      return d >= 0 && d % n === 0;
    }
    case "interval_weeks": {
      const w = Math.max(1, Number(routine.intervalValue) || 1);
      const weeksDiff = getSundayWeekDiff(routine.baseDate || targetDateStr, targetDateStr);
      const days = Array.isArray(routine.weekIntervalDays) && routine.weekIntervalDays.length > 0 ? routine.weekIntervalDays : [parseLocalDate(routine.baseDate || targetDateStr).getDay()];
      return weeksDiff >= 0 && weeksDiff % w === 0 && days.includes(targetWeekday);
    }
    case "weekly_days": return (routine.daysOfWeek || []).includes(targetWeekday);
    default: return false;
  }
}

function getRecurrenceBadgeLabel(routine: RoutineItem): string {
  switch (routine.recurrenceType) {
    case "daily": return "DAILY";
    case "interval_days": return `EVERY ${Math.max(1, Number(routine.intervalValue) || 1)}D`;
    case "interval_weeks": {
      const w = Math.max(1, Number(routine.intervalValue) || 1);
      const days = (routine.weekIntervalDays || []).map((d) => WEEKDAYS_SUN_SAT[d]).join("/");
      return `EVERY ${w}W${days ? ` [${days}]` : ""}`;
    }
    case "weekly_days": return (routine.daysOfWeek || []).map((d) => WEEKDAYS_SUN_SAT[d]).join("/") || "WEEKLY";
    default: return "RECURRING";
  }
}

function generateMonthGrid(year: number, monthIndex: number) {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const startDayOfWeek = firstOfMonth.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = startDayOfWeek + daysInMonth > 35 ? 42 : 35;
  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, monthIndex, 1 - startDayOfWeek + i);
    cells.push({ date: d, dateStr: toLocalISODate(d), dayNum: d.getDate(), weekday: d.getDay(), isCurrentMonth: d.getMonth() === monthIndex });
  }
  return cells;
}

function getCategoryHighlightStyle(category: EventCategory, isDark: boolean) {
  if (category === "Exam") {
    return {
      bg: "#dc2626",
      border: "#fca5a5",
      text: "#ffffff",
      subtext: "rgba(255,255,255,0.88)",
      pillBg: "rgba(0,0,0,0.32)",
      badge: isDark ? "bg-rose-500/20 text-rose-300 border-rose-500/50" : "bg-rose-100 text-rose-800 border-rose-400",
    };
  }
  if (category === "Project") {
    return {
      bg: "#ea580c",
      border: "#fdba74",
      text: "#ffffff",
      subtext: "rgba(255,255,255,0.88)",
      pillBg: "rgba(0,0,0,0.30)",
      badge: isDark ? "bg-amber-500/20 text-amber-300 border-amber-500/50" : "bg-amber-100 text-amber-800 border-amber-400",
    };
  }
  if (category === "Homework") {
    return {
      bg: "#0284c7",
      border: "#7dd3fc",
      text: "#ffffff",
      subtext: "rgba(255,255,255,0.90)",
      pillBg: "rgba(0,0,0,0.28)",
      badge: isDark ? "bg-sky-500/20 text-sky-300 border-sky-500/50" : "bg-sky-100 text-sky-800 border-sky-400",
    };
  }
  return {
    bg: "#334155",
    border: "#94a3b8",
    text: "#ffffff",
    subtext: "rgba(255,255,255,0.85)",
    pillBg: "rgba(0,0,0,0.28)",
    badge: isDark ? "bg-zinc-700/40 text-zinc-200 border-zinc-600" : "bg-zinc-200 text-zinc-800 border-zinc-400",
  };
}

interface FusedBlockItem {
  lead: TimetableSlot;
  slots: TimetableSlot[];
  groupSlotIds: string[];
  rowSpan: number;
  startTime: string;
  endTime: string;
  fullStartTime: string;
  fullEndTime: string;
  periodLabel: string;
  isCrossLunch: boolean;
}

function buildFusedDayBlocks(timetable: TimetableSlot[], day: number) {
  const daySlots = timetable.filter((s) => s.day === day).slice().sort((a, b) => a.period - b.period);
  const slotByPeriod = new Map<number, TimetableSlot>(daySlots.map((s) => [s.period, s]));
  const skipPeriods = new Set<number>();
  const blocksByStartPeriod = new Map<number, FusedBlockItem>();
  const orderedBlocks: FusedBlockItem[] = [];

  let p = 1;
  while (p <= 10) {
    const curr = slotByPeriod.get(p);
    if (!curr) {
      p++;
      continue;
    }
    const fullRun: TimetableSlot[] = [curr];
    let nextP = p + 1;
    while (nextP <= 10) {
      const cand = slotByPeriod.get(nextP);
      if (cand && cand.title.trim().toLowerCase() === curr.title.trim().toLowerCase() && (cand.entryType || "Class") === (curr.entryType || "Class")) {
        fullRun.push(cand);
        nextP++;
      } else {
        break;
      }
    }

    const groupSlotIds = fullRun.map((s) => s.id);
    const firstP = fullRun[0].period;
    const lastP = fullRun[fullRun.length - 1].period;
    const fullPeriodLabel = fullRun.length > 1 ? `P${firstP}–P${lastP}` : `P${firstP}`;
    const fullStartTime = fullRun[0].startTime;
    const fullEndTime = fullRun[fullRun.length - 1].endTime;
    const preLunch = fullRun.filter((s) => s.period <= 5);
    const postLunch = fullRun.filter((s) => s.period >= 6);
    const isCrossLunch = preLunch.length > 0 && postLunch.length > 0;

    orderedBlocks.push({
      lead: curr,
      slots: fullRun,
      groupSlotIds,
      rowSpan: fullRun.length,
      startTime: fullStartTime,
      endTime: fullEndTime,
      fullStartTime,
      fullEndTime,
      periodLabel: isCrossLunch ? `${fullPeriodLabel} (LUNCH SPLIT)` : fullPeriodLabel,
      isCrossLunch,
    });

    if (isCrossLunch) {
      preLunch.slice(1).forEach((s) => skipPeriods.add(s.period));
      postLunch.slice(1).forEach((s) => skipPeriods.add(s.period));
      blocksByStartPeriod.set(preLunch[0].period, {
        lead: preLunch[0],
        slots: preLunch,
        groupSlotIds,
        rowSpan: preLunch.length,
        startTime: preLunch[0].startTime,
        endTime: preLunch[preLunch.length - 1].endTime,
        fullStartTime,
        fullEndTime,
        periodLabel: `${fullPeriodLabel} (LUNCH SPLIT)`,
        isCrossLunch: true,
      });
      blocksByStartPeriod.set(postLunch[0].period, {
        lead: postLunch[0],
        slots: postLunch,
        groupSlotIds,
        rowSpan: postLunch.length,
        startTime: postLunch[0].startTime,
        endTime: postLunch[postLunch.length - 1].endTime,
        fullStartTime,
        fullEndTime,
        periodLabel: `${fullPeriodLabel} (CONT.)`,
        isCrossLunch: true,
      });
    } else {
      fullRun.slice(1).forEach((s) => skipPeriods.add(s.period));
      blocksByStartPeriod.set(firstP, {
        lead: curr,
        slots: fullRun,
        groupSlotIds,
        rowSpan: fullRun.length,
        startTime: fullStartTime,
        endTime: fullEndTime,
        fullStartTime,
        fullEndTime,
        periodLabel: fullPeriodLabel,
        isCrossLunch: false,
      });
    }
    p = lastP + 1;
  }
  return { blocksByStartPeriod, skipPeriods, orderedBlocks };
}

function playChime(type: "tick" | "complete" = "tick"): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    if (type === "complete") {
      o.type = "triangle"; o.frequency.setValueAtTime(523.25, now); o.frequency.setValueAtTime(783.99, now + 0.06);
      g.gain.setValueAtTime(0.08, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.19);
      setTimeout(() => ctx.close().catch(() => {}), 250);
    } else {
      o.type = "sine"; o.frequency.setValueAtTime(740, now);
      g.gain.setValueAtTime(0.05, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.07);
      setTimeout(() => ctx.close().catch(() => {}), 150);
    }
  } catch { /* ignore */ }
}

async function safeCopyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fallback */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.top = "-9999px";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); document.body.removeChild(ta); return ok;
  } catch { return false; }
}

function buildImageScheduleMacroJson(): string {
  const subjectDefs: SubjectItem[] = [
    { name: "Computer science", importance: 4 }, { name: "Mongolian language", importance: 2 },
    { name: "Mathematics", importance: 5 }, { name: "Geo", importance: 3 },
    { name: "Chemistry", importance: 5 }, { name: "Global perspectives", importance: 3 },
    { name: "English", importance: 4 }, { name: "Literature", importance: 2 },
    { name: "PE", importance: 1 }, { name: "Korean", importance: 3 },
    { name: "MS", importance: 2 }, { name: "Social studies", importance: 2 },
  ];
  const impMap = Object.fromEntries(subjectDefs.map((s) => [s.name, s.importance]));
  const matrix: Record<number, string[]> = {
    1: ["Computer science", "Computer science", "Mathematics", "Mathematics", "English", "Chemistry", "Chemistry", "Mongolian language", "Global perspectives", "PE"],
    2: ["Mathematics", "Mathematics", "Chemistry", "Geo", "English", "Korean", "Korean", "Social studies", "Computer science", "MS"],
    3: ["Global perspectives", "Global perspectives", "English", "Literature", "Mathematics", "Mathematics", "Mongolian language", "Chemistry", "PE", "Korean"],
    4: ["Chemistry", "Chemistry", "Computer science", "Computer science", "Geo", "English", "Literature", "Mathematics", "Social studies", "MS"],
    5: ["English", "Korean", "Mathematics", "Global perspectives", "Computer science", "Geo", "Mongolian language", "Literature", "Chemistry", "Social studies"],
  };
  const timetable: Omit<TimetableSlot, "id">[] = [];
  for (let day = 1; day <= 5; day++) {
    PERIOD_SLOTS.forEach((slot, idx) => {
      const title = matrix[day][idx];
      timetable.push({ title, day, period: slot.period, startTime: slot.startTime, endTime: slot.endTime, room: `Period ${slot.period}`, importance: impMap[title] || 3, entryType: "Class", scope: "recurring" });
    });
  }
  return JSON.stringify({ protocol: "FLOWTIMETABLE-V1", subjects: subjectDefs, timetable }, null, 2);
}

// ============================================================================
// 5. MAIN HERMES COMPONENT
// ============================================================================
export default function Hermes() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try { return localStorage.getItem(LOCAL_THEME_STORAGE) === "light" ? "light" : "dark"; } catch { return "dark"; }
  });

  const [workspace, setWorkspace] = useState<WorkspaceState>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      return saved ? normalizeWorkspace(JSON.parse(saved)) : getEmptyWorkspace();
    } catch { return getEmptyWorkspace(); }
  });

  const [activeTab, setActiveTab] = useState<NavTabId>("dashboard");
  const [sidebarRetracted, setSidebarRetracted] = useState<boolean>(() => {
    try { return localStorage.getItem("hermes_sidebar_retracted") === "true"; } catch { return false; }
  });
  const [homeFeedTab, setHomeFeedTab] = useState<"hw" | "events">("hw");
  const [noteFilter, setNoteFilter] = useState<string>("ALL");
  const [simulateEvening, setSimulateEvening] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [dbStatus, setDbStatus] = useState<"CONNECTING" | "SYNCED" | "SAVING" | "ERROR" | "LOCAL">("CONNECTING");
  const [dbError, setDbError] = useState("");
  const [cloudUser, setCloudUser] = useState<{ uid: string } | null>(null);
  const [saveTick, setSaveTick] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [calendarHorizon, setCalendarHorizon] = useState<1 | 3>(1);
  const [calendarCursor, setCalendarCursor] = useState(() => ({ year: new Date().getFullYear(), month: new Date().getMonth() }));
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() => toLocalISODate(new Date()));

  const [qaTitle, setQaTitle] = useState("");
  const [qaSubject, setQaSubject] = useState("");
  const [qaDate, setQaDate] = useState(() => toLocalISODate(new Date()));
  const [qaCategory, setQaCategory] = useState<EventCategory>("Homework");

  const [noteDraft, setNoteDraft] = useState("");
  const [noteDraftCat, setNoteDraftCat] = useState("Inbox");
  const [noteDraftSubject, setNoteDraftSubject] = useState("");

  const [calendarDayModalOpen, setCalendarDayModalOpen] = useState(false);
  const [subjectDossierModalOpen, setSubjectDossierModalOpen] = useState(false);
  const [activeDossierSubject, setActiveDossierSubject] = useState("");
  const [timetableCellModalOpen, setTimetableCellModalOpen] = useState(false);
  const [activeTimetableCell, setActiveTimetableCell] = useState<{ dateStr: string; dayLabel: string; title: string; periodLabel: string; startTime: string; endTime: string; groupSlotIds: string[] } | null>(null);
  const [codeImportModalOpen, setCodeImportModalOpen] = useState(false);
  const [codeImportText, setCodeImportText] = useState("");
  const [routineModalOpen, setRoutineModalOpen] = useState(false);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [geminiBufferText, setGeminiBufferText] = useState("");
  const [dbModalOpen, setDbModalOpen] = useState(false);
  const [linksModalOpen, setLinksModalOpen] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);

  const [rtTitle, setRtTitle] = useState("");
  const [rtSector, setRtSector] = useState<RoutineSector>("Academic");
  const [rtSubject, setRtSubject] = useState("");
  const [rtTimeOfDay, setRtTimeOfDay] = useState("");
  const [rtEnergy, setRtEnergy] = useState<RoutineEnergy>("high");

  const [evTitle, setEvTitle] = useState("");
  const [evCategory, setEvCategory] = useState<EventCategory>("Homework");
  const [evDate, setEvDate] = useState(() => toLocalISODate(new Date()));
  const [evTime, setEvTime] = useState("09:00");
  const [evSubject, setEvSubject] = useState("");
  const [evWeightPct, setEvWeightPct] = useState("");

  const [subName, setSubName] = useState("");

  const [slotTitle, setSlotTitle] = useState("");
  const [slotEntryType, setSlotEntryType] = useState<TimetableEntryType>("Class");
  const [slotScope, setSlotScope] = useState<TimetableScope>("recurring");
  const [slotDay, setSlotDay] = useState(1);
  const [slotPeriod, setSlotPeriod] = useState(1);
  const [slotStartTime, setSlotStartTime] = useState("08:00");
  const [slotEndTime, setSlotEndTime] = useState("08:40");
  const [slotRoom, setSlotRoom] = useState("");

  const [newLinkLabel, setNewLinkLabel] = useState("");
  const [newLinkUrl, setNewLinkUrl] = useState("");
  const [newLinkTone, setNewLinkTone] = useState<"rose" | "amber" | "sky">("sky");
  const [newTermName, setNewTermName] = useState("");

  const dbRef = useRef<unknown>(null);
  const dirtyRef = useRef(false);
  const latestWorkspaceRef = useRef(workspace);
  latestWorkspaceRef.current = workspace;
  const isDark = theme === "dark";

  useEffect(() => {
    const rootEl = document.documentElement;
    if (isDark) rootEl.classList.add("dark");
    else rootEl.classList.remove("dark");
    try { localStorage.setItem(LOCAL_THEME_STORAGE, theme); } catch { /* ignore */ }
  }, [theme, isDark]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  const pushToast = useCallback((message: string, tone: ToastItem["tone"] = "info") => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  const effectiveNow = useMemo(() => (simulateEvening ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 30, 0, 0) : now), [now, simulateEvening]);
  const todayStr = useMemo(() => toLocalISODate(effectiveNow), [effectiveNow]);
  const currentWeekKey = useMemo(() => getWeekStartISO(effectiveNow), [effectiveNow]);
  const tomorrowDate = useMemo(() => addDays(effectiveNow, 1), [effectiveNow]);
  const tomorrowStr = useMemo(() => toLocalISODate(tomorrowDate), [tomorrowDate]);
  const isEveningMode = useMemo(() => simulateEvening || effectiveNow.getHours() >= 20, [effectiveNow, simulateEvening]);

  useEffect(() => {
    try { localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(workspace)); } catch { /* ignore */ }
  }, [workspace]);

  useEffect(() => {
    if (workspace.lastWeekKey && workspace.lastWeekKey !== currentWeekKey) {
      setWorkspace((prev) => ({
        ...prev,
        lastWeekKey: currentWeekKey,
        timetable: prev.timetable.filter((s) => s.scope !== "this_week" || s.weekKey === currentWeekKey),
      }));
    }
  }, [currentWeekKey, workspace.lastWeekKey]);

  const isWorkspaceEmpty = (ws: WorkspaceState | null | undefined) =>
    !ws || ((ws.timetable || []).length === 0 && (ws.events || []).length === 0 && (ws.routines || []).length === 0 && (ws.notes || []).length === 0 && (ws.subjects || []).length === 0);

  useEffect(() => {
    const imports = window.FIREBASE_IMPORTS;
    const cfg = window.__firebase_config || DEFAULT_FIREBASE_CONFIG;
    if (!imports || !cfg?.apiKey || !cfg?.projectId) { setDbStatus("LOCAL"); return; }

    let unsubSnap: (() => void) | null = null;
    let unsubAuth: (() => void) | null = null;
    let cancelled = false;

    async function connectDb() {
      try {
        setDbStatus("CONNECTING");
        setDbError("");
        const existingApps = typeof imports!.getApps === "function" ? imports!.getApps() : [];
        const app = existingApps.length > 0 ? existingApps[0] : imports!.initializeApp(cfg);
        const auth = imports!.getAuth(app);
        const db = imports!.getFirestore(app);
        dbRef.current = db;
        unsubAuth = imports!.onAuthStateChanged(auth, async (user) => {
          if (!user || cancelled) return;
          setCloudUser(user);
          const docRef = imports!.doc(db, "artifacts", APP_ID, "public", "data", "studentWorkspaces", OWNER_WORKSPACE_ID);
          try {
            if (typeof imports!.getDoc === "function") {
              const initSnap = await imports!.getDoc(docRef);
              if (!cancelled && initSnap.exists()) {
                const d = initSnap.data();
                if (d?.workspaceJson) {
                  const remote = normalizeWorkspace(JSON.parse(d.workspaceJson));
                  setWorkspace((curr) => {
                    if (!dirtyRef.current && (isWorkspaceEmpty(curr) || (!isWorkspaceEmpty(remote) && (remote.lastUpdated || 0) >= (curr.lastUpdated || 0)))) return remote;
                    if (!isWorkspaceEmpty(curr) && (isWorkspaceEmpty(remote) || (curr.lastUpdated || 0) > (remote.lastUpdated || 0))) {
                      dirtyRef.current = true;
                      setTimeout(() => setSaveTick((t) => t + 1), 50);
                    }
                    return curr;
                  });
                }
              } else if (!cancelled && !initSnap.exists() && !isWorkspaceEmpty(latestWorkspaceRef.current)) {
                dirtyRef.current = true;
                setSaveTick((t) => t + 1);
              }
            }
          } catch { /* ignore */ }

          unsubSnap = imports!.onSnapshot(
            docRef,
            (snap) => {
              if (cancelled) return;
              if (snap.exists()) {
                const data = snap.data();
                let parsed: unknown = null;
                if (data?.workspaceJson) { try { parsed = JSON.parse(data.workspaceJson); } catch { /* ignore */ } }
                if (parsed) {
                  const remote = normalizeWorkspace(parsed);
                  setWorkspace((curr) => (!dirtyRef.current && (isWorkspaceEmpty(curr) || (!isWorkspaceEmpty(remote) && (remote.lastUpdated || 0) >= (curr.lastUpdated || 0))) ? remote : curr));
                }
              }
              setDbStatus("SYNCED");
              setDbError("");
            },
            (err) => {
              setDbStatus("ERROR");
              setDbError(err instanceof Error ? err.message : "Cloud read error");
            }
          );
        });
        if (window.__initial_auth_token) await imports!.signInWithCustomToken(auth, window.__initial_auth_token);
        else await imports!.signInAnonymously(auth);
      } catch (err) {
        setDbStatus("ERROR");
        setDbError(err instanceof Error ? err.message : "Cloud connection failed");
      }
    }
    connectDb();
    return () => { cancelled = true; unsubSnap?.(); unsubAuth?.(); };
  }, []);

  useEffect(() => {
    if (!dirtyRef.current || !cloudUser || !dbRef.current || !window.FIREBASE_IMPORTS) return;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    async function flush() {
      const imports = window.FIREBASE_IMPORTS!;
      try {
        setDbStatus("SAVING");
        const payload = latestWorkspaceRef.current;
        const docRef = imports.doc(dbRef.current, "artifacts", APP_ID, "public", "data", "studentWorkspaces", OWNER_WORKSPACE_ID);
        await imports.setDoc(docRef, { workspaceJson: JSON.stringify(payload), updatedAt: payload.lastUpdated || Date.now(), updatedBy: cloudUser!.uid });
        if (!cancelled) { dirtyRef.current = false; setDbStatus("SYNCED"); setDbError(""); }
      } catch (err) {
        if (!cancelled) {
          setDbStatus("ERROR");
          setDbError(err instanceof Error ? err.message : "Cloud save failed");
          retryTimer = setTimeout(() => setSaveTick((t) => t + 1), 3500);
        }
      }
    }
    flush();
    return () => { cancelled = true; if (retryTimer) clearTimeout(retryTimer); };
  }, [saveTick, cloudUser]);

  const forcePullFromCloud = useCallback(async (silent = false) => {
    const imports = window.FIREBASE_IMPORTS;
    if (!imports || !dbRef.current || !imports.getDoc) {
      if (!silent) pushToast("CLOUD NOT CONNECTED", "error");
      return;
    }
    try {
      if (!silent) setDbStatus("CONNECTING");
      const docRef = imports.doc(dbRef.current, "artifacts", APP_ID, "public", "data", "studentWorkspaces", OWNER_WORKSPACE_ID);
      const snap = await imports.getDoc(docRef);
      if (snap.exists()) {
        const d = snap.data();
        if (d?.workspaceJson) {
          dirtyRef.current = false;
          setWorkspace(normalizeWorkspace(JSON.parse(d.workspaceJson)));
          setDbStatus("SYNCED");
          setDbError("");
          if (!silent) pushToast("PULLED LATEST DATA FROM CLOUD", "success");
          return;
        }
      }
      setDbStatus("SYNCED");
    } catch (err) {
      setDbStatus("ERROR");
      setDbError(err instanceof Error ? err.message : "Pull failed");
    }
  }, [pushToast]);

  const mutateWorkspace = useCallback((updater: WorkspaceState | ((prev: WorkspaceState) => WorkspaceState)) => {
    dirtyRef.current = true;
    setWorkspace((prev) => {
      const next = normalizeWorkspace(typeof updater === "function" ? updater(prev) : updater);
      next.lastUpdated = Date.now();
      next.lastWeekKey = currentWeekKey;
      next.terms = next.terms.map((t) => (t.id === next.activeTermId ? { ...t, timetable: next.timetable, subjects: next.subjects } : t));
      return next;
    });
    setSaveTick((t) => t + 1);
  }, [currentWeekKey]);

  // Keyboard shortcuts (1-5 tabs, N deadline, R routine, G Gemini, Esc close)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = ((e.target as HTMLElement)?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key === "Escape") {
        setCalendarDayModalOpen(false); setSubjectDossierModalOpen(false); setTimetableCellModalOpen(false); setCodeImportModalOpen(false);
        setRoutineModalOpen(false); setEventModalOpen(false); setSubjectModalOpen(false); setSlotModalOpen(false);
        setGeminiModalOpen(false); setDbModalOpen(false); setLinksModalOpen(false); setTermsModalOpen(false);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "1") setActiveTab("dashboard");
      else if (e.key === "2") setActiveTab("timetable");
      else if (e.key === "3") setActiveTab("calendar");
      else if (e.key === "4") setActiveTab("routines");
      else if (e.key === "5") setActiveTab("notes");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeTerm = useMemo(() => workspace.terms.find((t) => t.id === workspace.activeTermId) || { id: "term-1", name: "CURRENT TERM" }, [workspace.terms, workspace.activeTermId]);
  const subjectCatalog = useMemo(() => {
    const map = new Map<string, SubjectItem>();
    workspace.subjects.forEach((s) => { if (s?.name) map.set(s.name, { name: s.name }); });
    workspace.timetable.forEach((t) => { if (t?.title && !map.has(t.title)) map.set(t.title, { name: t.title }); });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [workspace.subjects, workspace.timetable]);

  const activeTimetable = useMemo(() => workspace.timetable.filter((s) => s.scope !== "this_week" || !s.weekKey || s.weekKey === currentWeekKey), [workspace.timetable, currentWeekKey]);
  const todayWeekday = effectiveNow.getDay();
  const todayClasses = useMemo(() => activeTimetable.filter((s) => s.day === todayWeekday).slice().sort((a, b) => a.period - b.period), [activeTimetable, todayWeekday]);
  const todayHwChecks = workspace.homeworkChecks[todayStr] || [];
  const todayHwDoneCount = todayClasses.filter((c) => todayHwChecks.includes(c.id)).length;
  const todayRoutines = useMemo(() => workspace.routines.filter((r) => isRoutineDueOnDate(r, todayStr)), [workspace.routines, todayStr]);
  const todayRoutineCompletedCount = useMemo(() => todayRoutines.filter((r) => r.completedDates.includes(todayStr)).length, [todayRoutines, todayStr]);
  const todayRoutineProgressPct = todayRoutines.length === 0 ? 0 : Math.round((todayRoutineCompletedCount / todayRoutines.length) * 100);

  const sortedEvents = useMemo(() => workspace.events.slice().sort((a, b) => (Boolean(a.completed) !== Boolean(b.completed) ? (a.completed ? 1 : -1) : `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))), [workspace.events]);
  const hwEvents = useMemo(() => sortedEvents.filter((e) => e.category === "Homework"), [sortedEvents]);
  const nonHwEvents = useMemo(() => sortedEvents.filter((e) => e.category !== "Homework"), [sortedEvents]);

  const sleepGuardian = useMemo(() => {
    const tmrDay = tomorrowDate.getDay();
    const tmrClasses = activeTimetable.filter((c) => c.day === tmrDay).slice().sort((a, b) => a.startTime.localeCompare(b.startTime));
    const firstCall = tmrClasses.length > 0 ? { time: tmrClasses[0].startTime, title: `${tmrClasses[0].title} (P${tmrClasses[0].period})` } : { time: "08:00", title: "Default 08:00 Baseline" };
    const firstMins = parseTimeMinutes(firstCall.time) ?? 480;
    const morningBuffer = Math.max(15, Number(workspace.wellness.morningRoutineMins ?? 60));
    const targetMins = ((firstMins - morningBuffer - 8 * 60) % 1440 + 1440) % 1440;
    const targetHHMM = formatMinutesToHHMM(targetMins);
    const nowMins = effectiveNow.getHours() * 60 + effectiveNow.getMinutes();
    const rem = ((targetMins - nowMins) % 1440 + 1440) % 1440;
    return { tomorrowWeekdayName: tomorrowDate.toLocaleDateString("en-US", { weekday: "long" }), firstCall, morningBuffer, targetHHMM, remH: Math.floor(rem / 60), remM: rem % 60 };
  }, [activeTimetable, workspace.wellness, tomorrowDate, effectiveNow]);

  const filteredNotes = useMemo(() => {
    const list = workspace.notes.slice().sort((a, b) => (Boolean(a.pinned) !== Boolean(b.pinned) ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt));
    return noteFilter === "ALL" ? list : list.filter((n) => (n.category || "Inbox") === noteFilter);
  }, [workspace.notes, noteFilter]);

  const toggleHomeworkCheck = useCallback((dateStr: string, slotIdsInput: string | string[]) => {
    const ids = Array.isArray(slotIdsInput) ? slotIdsInput : [slotIdsInput];
    mutateWorkspace((prev) => {
      const existing = prev.homeworkChecks[dateStr] || [];
      const allChecked = ids.every((id) => existing.includes(id));
      playChime(allChecked ? "tick" : "complete");
      return { ...prev, homeworkChecks: { ...prev.homeworkChecks, [dateStr]: allChecked ? existing.filter((id) => !ids.includes(id)) : Array.from(new Set([...existing, ...ids])) } };
    });
  }, [mutateWorkspace]);

  const toggleEventCompleted = useCallback((eventId: string) => {
    mutateWorkspace((prev) => ({
      ...prev,
      events: prev.events.map((e) => (e.id === eventId ? { ...e, completed: !e.completed } : e)),
    }));
    playChime("complete");
  }, [mutateWorkspace]);

  const glassCard = isDark ? "rounded-2xl bg-white/[0.04] backdrop-blur-xl border border-white/[0.10]" : "rounded-2xl bg-white/75 backdrop-blur-xl border border-zinc-900/[0.09]";
  const glassSubtle = isDark ? "rounded-xl bg-white/[0.03] backdrop-blur-md border border-white/[0.08] text-zinc-200" : "rounded-xl bg-white/60 backdrop-blur-md border border-zinc-900/[0.08] text-zinc-800";
  const inputSurface = isDark ? "rounded-xl bg-black/40 border border-white/15 text-zinc-100 focus:border-sky-400 focus:outline-none text-sm min-h-[42px]" : "rounded-xl bg-white/85 border border-zinc-300 text-zinc-900 text-sm min-h-[42px]";
  const primaryBtn = isDark ? "rounded-xl bg-gradient-to-b from-white to-zinc-200 text-zinc-950 border border-white/80 min-h-[42px]" : "rounded-xl bg-zinc-950 text-white border border-zinc-950 min-h-[42px]";
  const secondaryBtn = isDark ? "rounded-xl bg-white/[0.06] text-zinc-200 border border-white/[0.12] min-h-[40px]" : "rounded-xl bg-white/80 text-zinc-900 border border-zinc-900/12 min-h-[40px]";
  const mutedText = isDark ? "text-zinc-400" : "text-zinc-500";

  const navTabOptions: SegmentOption<NavTabId>[] = [
    { value: "dashboard", label: "DASHBOARD", mobileLabel: "HOME", icon: "compass" },
    { value: "timetable", label: "TIMETABLE", mobileLabel: "MATRIX", icon: "grid" },
    { value: "calendar", label: "CALENDAR", mobileLabel: "CALENDAR", icon: "calendar" },
    { value: "routines", label: "ROUTINES", mobileLabel: "ROUTINES", icon: "checkSquare" },
    { value: "notes", label: "NOTES", mobileLabel: "NOTES", icon: "fileText" },
  ];

  const getAssignedJobsForDayBlock = useCallback((dateStr: string, groupSlotIds: string[], subjectTitle: string) => {
    const subLower = (subjectTitle || "").trim().toLowerCase();
    const jobs = workspace.events.filter((e) => {
      if (e.completed || e.date !== dateStr) return false;
      if (Array.isArray(e.slotIds) && e.slotIds.length > 0) return e.slotIds.some((id) => groupSlotIds.includes(id));
      return (e.subject || "").trim().toLowerCase() === subLower;
    });
    if (jobs.length === 0) return { jobs: [], style: null };
    const cat: EventCategory = jobs.some((j) => j.category === "Exam") ? "Exam" : jobs.some((j) => j.category === "Project") ? "Project" : jobs.some((j) => j.category === "Homework") ? "Homework" : "General";
    return { jobs, style: getCategoryHighlightStyle(cat, isDark) };
  }, [workspace.events, isDark]);

  const fusedByDay: Record<number, ReturnType<typeof buildFusedDayBlocks>> = {};
  WEEKDAYS_MON_SUN.forEach((wd) => { fusedByDay[wd.day] = buildFusedDayBlocks(activeTimetable, wd.day); });

  return (
    <div className={`min-h-screen relative pb-28 lg:pb-12 ${isDark ? "bg-[#05070c] text-zinc-100" : "bg-[#eef2f7] text-zinc-900"}`}>
      <CursorAmbientGlow isDark={isDark} />
      <StarfieldConstellationCanvas isDark={isDark} />
      <header className={`sticky top-0 z-40 h-16 border-b backdrop-blur-2xl ${isDark ? "bg-[#05070c]/75 border-white/10" : "bg-white/75 border-zinc-900/10"}`}>
        <div className="max-w-[1640px] mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-[#f8fafc] border border-zinc-300/60">
              <svg viewBox="0 0 64 64" className="w-7 h-7" aria-hidden="true">
                <path d="M18 15h6v14h16V15h6v34h-6V34.5H24V49h-6V15z" fill="#0a2540" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-black uppercase text-sm sm:text-base">HERMES</span>
                <button onClick={() => setTermsModalOpen(true)} className="font-mono text-[9px] px-1.5 py-0.5 rounded-md border border-sky-400/40 bg-sky-500/15 text-sky-300 uppercase">{activeTerm.name}</button>
              </div>
              <div className={`font-mono text-[10px] uppercase ${mutedText}`}>{todayStr} • {simulateEvening ? "20:30 [SIM]" : `${pad2(effectiveNow.getHours())}:${pad2(effectiveNow.getMinutes())}`}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button onClick={() => setDbModalOpen(true)} className={`px-2.5 py-2 rounded-xl border font-mono text-[10px] uppercase ${secondaryBtn}`}>AUTO DB: {dbStatus}</button>
            <button onClick={() => setTheme(isDark ? "light" : "dark")} className={`p-2 border ${secondaryBtn}`}><SvgIcon name={isDark ? "sun" : "moon"} size={15} /></button>
            <button onClick={() => setSimulateEvening((v) => !v)} className={`px-2.5 py-2 rounded-xl font-mono text-[10px] uppercase border ${simulateEvening ? "bg-amber-400 text-zinc-950 font-bold" : secondaryBtn}`}><SvgIcon name="zap" size={12} /></button>
            <button onClick={() => { setGeminiBufferText(`# HERMES (${todayStr})`); setGeminiModalOpen(true); }} className={`px-3 py-2 rounded-xl font-mono text-[10px] uppercase border font-bold ${secondaryBtn}`}><SvgIcon name="sparkles" size={13} className="text-amber-400" /></button>
          </div>
        </div>
      </header>

      <div className="relative z-10 max-w-[1640px] mx-auto flex items-start gap-4 sm:gap-6 px-3 sm:px-6 pt-5">
        <aside className={`hidden lg:flex flex-col shrink-0 sticky top-20 p-2.5 gap-3 transition-all duration-300 ${glassCard} ${sidebarRetracted ? "w-[74px]" : "w-56"}`}>
          <div className={`flex items-center ${sidebarRetracted ? "justify-center" : "justify-between px-1.5"}`}>
            {!sidebarRetracted && <span className={`font-mono text-[10px] font-bold uppercase ${mutedText}`}>NAVIGATION</span>}
            <button onClick={() => setSidebarRetracted((p) => { const n = !p; try { localStorage.setItem("hermes_sidebar_retracted", String(n)); } catch { /* ignore */ } return n; })} className={`p-2 rounded-lg border ${secondaryBtn}`}>
              <SvgIcon name={sidebarRetracted ? "chevronRight" : "chevronLeft"} size={14} />
            </button>
          </div>
          <LiquidSegmentGroup
            options={navTabOptions}
            value={activeTab}
            onChange={setActiveTab}
            isDark={isDark}
            className="flex flex-col gap-1.5"
            buttonClassName={`w-full px-3 py-2.5 font-mono text-xs uppercase flex items-center ${sidebarRetracted ? "justify-center" : "justify-start gap-2.5"}`}
            renderLabel={(opt) => <span className="flex items-center gap-2.5">{opt.icon && <SvgIcon name={opt.icon} size={15} />}{!sidebarRetracted && <span>{opt.label}</span>}</span>}
          />
        </aside>

        <main className="flex-1 min-w-0 space-y-6">
        <section className={`p-3 sm:px-5 flex flex-wrap items-center justify-between gap-2 ${glassCard}`}>
          <div className="flex items-center gap-2">
            <span className="px-2 py-1 rounded-md border border-white/15 font-mono text-[10px] font-bold uppercase">QUICK DISPATCH</span>
            <button onClick={() => setLinksModalOpen(true)} className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] uppercase ${secondaryBtn}`}>EDIT LINKS</button>
          </div>
          <div className="flex flex-wrap gap-2">
            {workspace.quickLinks.map((lnk) => (
              <a key={lnk.id} href={lnk.url} target="_blank" rel="noopener noreferrer" className={`px-3 py-2 font-mono text-[10px] uppercase border flex items-center gap-1.5 ${secondaryBtn}`}>
                <span>{lnk.label}</span><SvgIcon name="externalLink" size={10} />
              </a>
            ))}
          </div>
        </section>

        {activeTab === "dashboard" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-6">
              <section className={`p-5 sm:p-8 space-y-4 ${glassCard}`}>
                <div className="flex justify-between items-center">
                  <h1 className="font-black uppercase text-xl">TODAY&apos;S OPERATIONAL CHECKLIST ({todayRoutineProgressPct}%)</h1>
                  <button onClick={() => setRoutineModalOpen(true)} className={`px-4 py-2 font-mono text-xs font-bold uppercase ${primaryBtn}`}>+ ROUTINE</button>
                </div>
                {todayRoutines.map((r) => {
                  const done = r.completedDates.includes(todayStr);
                  return (
                    <div key={r.id} className="p-3 rounded-xl border border-white/10 flex justify-between items-center">
                      <button onClick={() => mutateWorkspace((p) => ({ ...p, routines: p.routines.map((x) => (x.id === r.id ? { ...x, completedDates: done ? x.completedDates.filter((d) => d !== todayStr) : [...x.completedDates, todayStr] } : x)) }))} className={`font-bold text-sm ${done ? "line-through opacity-60" : ""}`}>
                        {done ? "✓ " : ""}{r.title}
                      </button>
                    </div>
                  );
                })}
              </section>

              <section className={`p-5 sm:p-8 space-y-4 ${glassCard}`}>
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <LiquidSegmentGroup
                    options={[
                      { value: "hw", label: `HW LIST (${hwEvents.filter((e) => !e.completed).length})` },
                      { value: "events", label: `EVENTS & EXAMS (${nonHwEvents.filter((e) => !e.completed).length})` },
                    ]}
                    value={homeFeedTab}
                    onChange={(v) => { setHomeFeedTab(v); setQaCategory(v === "hw" ? "Homework" : "Exam"); }}
                    isDark={isDark}
                    className="inline-flex gap-1"
                    buttonClassName="px-3 py-1.5 font-mono text-xs font-bold uppercase"
                  />
                  <button onClick={() => setEventModalOpen(true)} className={`px-4 py-2 rounded-none font-mono text-xs font-bold uppercase ${primaryBtn}`}>DETAILED EVENT</button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!qaTitle.trim()) return;
                    mutateWorkspace((p) => ({ ...p, events: [...p.events, { id: `ev-${Date.now()}`, title: qaTitle.trim(), category: qaCategory, date: qaDate, time: "09:00", subject: qaSubject.trim(), description: "", completed: false }] }));
                    setQaTitle("");
                  }}
                  className={`grid grid-cols-1 sm:grid-cols-12 border ${isDark ? "border-white/25 bg-black/35" : "border-zinc-400 bg-white"}`}
                >
                  <select value={qaCategory} onChange={(e) => setQaCategory(e.target.value as EventCategory)} className={`sm:col-span-2 px-3 py-2 rounded-none font-mono text-xs font-bold border-r ${inputSurface}`}>
                    <option value="Homework">HW</option><option value="Project">PROJECT</option><option value="Exam">EXAM</option><option value="General">EVENT</option>
                  </select>
                  <input type="text" placeholder="SUBJECT..." value={qaSubject} onChange={(e) => setQaSubject(e.target.value)} className={`sm:col-span-3 px-3 py-2 rounded-none font-bold uppercase border-r ${inputSurface}`} />
                  <input type="text" placeholder="TASK TITLE..." value={qaTitle} onChange={(e) => setQaTitle(e.target.value)} className={`sm:col-span-3 px-3 py-2 rounded-none border-r ${inputSurface}`} />
                  <input type="date" value={qaDate} onChange={(e) => setQaDate(e.target.value)} className={`sm:col-span-2 px-2 py-2 rounded-none font-mono border-r ${inputSurface}`} />
                  <button type="submit" className={`sm:col-span-2 px-3 py-2 rounded-none font-mono text-xs font-bold uppercase ${primaryBtn}`}>+ LOG</button>
                </form>

                <div className={`overflow-x-auto rounded-none border ${isDark ? "border-white/25" : "border-zinc-400"}`}>
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className={isDark ? "bg-white/[0.08] border-b border-white/25" : "bg-zinc-200 border-b border-zinc-400"}>
                        {homeFeedTab === "events" && <th className="p-2.5 font-mono text-[10px] uppercase border-r border-white/20">TYPE</th>}
                        <th className="p-2.5 font-mono text-[10px] uppercase border-r border-white/20">SUBJECT</th>
                        <th className="p-2.5 font-mono text-[10px] uppercase border-r border-white/20">TASK / DEADLINE</th>
                        <th className="p-2.5 font-mono text-[10px] uppercase border-r border-white/20">DATE</th>
                        <th className="p-2.5 font-mono text-[10px] uppercase text-center">STATUS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(homeFeedTab === "hw" ? hwEvents : nonHwEvents).map((ev) => (
                        <tr key={ev.id} className={`border-b last:border-b-0 ${isDark ? "border-white/15" : "border-zinc-300"} ${ev.completed ? "opacity-55 bg-emerald-500/10" : ""}`}>
                          {homeFeedTab === "events" && <td className="p-3 border-r border-white/15 font-mono text-[10px] uppercase font-bold">{ev.category}</td>}
                          <td className="p-3 border-r border-white/15 font-black text-lg uppercase">{ev.subject || "GENERAL"}</td>
                          <td className={`p-3 border-r border-white/15 font-semibold text-sm ${ev.completed ? "line-through" : ""}`}>{ev.title}</td>
                          <td className="p-3 border-r border-white/15 font-mono text-xs">{ev.date}</td>
                          <td className="p-2 text-center flex items-center justify-center gap-1">
                            <button onClick={() => toggleEventCompleted(ev.id)} className={`px-2.5 py-1.5 rounded-none border font-mono text-[10px] font-bold uppercase ${ev.completed ? "bg-emerald-400 text-zinc-950" : secondaryBtn}`}>{ev.completed ? "DONE" : "MARK"}</button>
                            <button onClick={() => mutateWorkspace((p) => ({ ...p, events: p.events.filter((x) => x.id !== ev.id) }))} className={`p-1.5 rounded-none border ${secondaryBtn}`}><SvgIcon name="trash2" size={13} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            <div className="lg:col-span-4 space-y-6">
              <section className={`p-5 sm:p-8 space-y-4 ${glassCard}`}>
                <h2 className="font-black uppercase text-lg">TODAY&apos;S CLASSES ({todayHwDoneCount}/{todayClasses.length})</h2>
                <div className={`overflow-x-auto rounded-none border ${isDark ? "border-white/25" : "border-zinc-400"}`}>
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-white/[0.08] border-b border-white/20">
                        <th className="p-2.5 font-mono text-[10px] uppercase border-r border-white/15">SUBJECT</th>
                        <th className="p-2.5 font-mono text-[10px] uppercase text-center">CHECK</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fusedByDay[todayWeekday].orderedBlocks.map((block) => {
                        const lead = block.lead;
                        const done = block.groupSlotIds.every((id) => todayHwChecks.includes(id));
                        return (
                          <tr key={lead.id} className="border-b last:border-b-0 border-white/15">
                            <td className="p-2.5 border-r border-white/15">
                              <div className={`font-black text-base uppercase ${done ? "line-through opacity-60" : ""}`}>{lead.title}</div>
                              <div className={`font-mono text-[10px] ${mutedText}`}>{block.periodLabel} • {block.fullStartTime}–{block.fullEndTime}</div>
                            </td>
                            <td className="p-2 text-center">
                              <button onClick={() => toggleHomeworkCheck(todayStr, block.groupSlotIds)} className={`px-2.5 py-1.5 rounded-none border font-mono text-[10px] font-bold uppercase ${done ? "bg-emerald-400 text-zinc-950" : secondaryBtn}`}>{done ? "DONE ✓" : "TODO"}</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
              <section className={`p-5 sm:p-8 space-y-4 ${glassCard}`}>
                <h2 className="font-black uppercase text-lg">8-HOUR SLEEP GUARDIAN</h2>
                <div className={`p-4 ${glassSubtle}`}>
                  <div className="font-mono text-xs text-sky-400">TARGET: {sleepGuardian.targetHHMM}</div>
                  <div className="font-mono font-extrabold text-2xl mt-1">IN {sleepGuardian.remH}H {sleepGuardian.remM}M</div>
                </div>
              </section>
            </div>
          </div>
        )}

        {activeTab === "timetable" && (
          <section className={`p-5 sm:p-8 space-y-5 ${glassCard}`}>
            <div className="flex flex-wrap justify-between items-center gap-3">
              <h1 className="font-black uppercase text-xl sm:text-2xl">7-DAY OPERATIONAL TIMETABLE</h1>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => { setCodeImportText(""); setCodeImportModalOpen(true); }} className={`px-3.5 py-2 font-mono text-xs font-bold uppercase border ${secondaryBtn}`}>IMPORT CODE</button>
                <button onClick={() => { setSlotDay(6); setSlotEntryType("Club"); setSlotScope("this_week"); setSlotModalOpen(true); }} className={`px-3.5 py-2 font-mono text-xs font-bold uppercase border ${secondaryBtn}`}>ADD CLASS / CLUB</button>
                <button onClick={() => mutateWorkspace((p) => ({ ...p, timetableLocked: !p.timetableLocked }))} className="px-4 py-2 rounded-xl font-mono text-xs font-bold uppercase bg-amber-400 text-zinc-950">{workspace.timetableLocked ? "EDIT MATRIX" : "LOCK & PERSIST"}</button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-xl border border-white/15">
              <table className="w-full min-w-[1140px] table-fixed border-collapse">
                <thead>
                  <tr className="bg-white/[0.05] border-b border-white/10">
                    <th className="w-28 p-3 text-left font-mono text-[10px] uppercase border-r border-white/10">PERIOD</th>
                    {WEEKDAYS_MON_SUN.map((wd) => <th key={wd.day} className="p-3 text-left font-black uppercase text-sm border-r last:border-r-0 border-white/10">{wd.short}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {PERIOD_SLOTS.map((pSlot) => (
                    <React.Fragment key={pSlot.period}>
                      <tr className="border-b border-white/10">
                        <td className="w-28 p-2.5 border-r border-white/10 font-mono text-xs">P{pSlot.period} ({pSlot.startTime})</td>
                        {WEEKDAYS_MON_SUN.map((wd) => {
                          const { blocksByStartPeriod, skipPeriods } = fusedByDay[wd.day];
                          if (skipPeriods.has(pSlot.period)) return null;
                          const block = blocksByStartPeriod.get(pSlot.period);
                          const colDateStr = getWeekDateForDayNumber(wd.day, effectiveNow);
                          if (!block) {
                            return <td key={wd.day} className="p-1.5 h-24 border-r last:border-r-0 border-white/10">{!workspace.timetableLocked && <button onClick={() => { setSlotDay(wd.day); setSlotPeriod(pSlot.period); setSlotStartTime(pSlot.startTime); setSlotEndTime(pSlot.endTime); setSlotModalOpen(true); }} className="w-full h-full border border-dashed border-zinc-600 font-mono text-[10px]">{wd.isWeekend ? "+ CLUB" : "+ ASSIGN"}</button>}</td>;
                          }
                          const lead = block.lead;
                          const groupSlotIds = block.groupSlotIds || block.slots.map((s) => s.id);
                          const checked = groupSlotIds.every((id) => (workspace.homeworkChecks[colDateStr] || []).includes(id));
                          const dayAssign = getAssignedJobsForDayBlock(colDateStr, groupSlotIds, lead.title);
                          const st = dayAssign.style || { bg: isDark ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.65)", border: isDark ? "rgba(255,255,255,0.14)" : "rgba(24,24,27,0.15)", text: isDark ? "#f4f4f5" : "#18181b" };
                          return (
                            <td key={wd.day} rowSpan={block.rowSpan} className="p-1.5 border-r last:border-r-0 border-white/10" style={{ height: `${block.rowSpan * 96}px` }}>
                              <div onClick={() => { setActiveTimetableCell({ dateStr: colDateStr, dayLabel: wd.label, title: lead.title, periodLabel: block.periodLabel, startTime: block.fullStartTime, endTime: block.fullEndTime, groupSlotIds }); setTimetableCellModalOpen(true); }} style={{ backgroundColor: st.bg, borderColor: st.border, color: st.text }} className={`relative w-full h-full p-2 rounded-none border-2 flex flex-col justify-between text-center cursor-pointer ${checked ? "opacity-40 grayscale" : ""}`}>
                                <div className="w-full flex items-center justify-between gap-1">
                                  <button onClick={(e) => { e.stopPropagation(); toggleHomeworkCheck(colDateStr, groupSlotIds); }} className="w-6 h-6 rounded-none border flex items-center justify-center shrink-0">{checked && <SvgIcon name="check" size={13} />}</button>
                                  <div className="font-mono text-[8px] font-bold uppercase truncate">{block.periodLabel}</div>
                                  <span className="w-6 shrink-0" />
                                </div>
                                <div className={`font-black uppercase text-xs my-auto ${checked ? "line-through" : ""}`}>{lead.title}</div>
                                <div className="font-mono text-[9px] opacity-80">{block.startTime}–{block.endTime}</div>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                      {pSlot.period === 5 && <tr><td colSpan={8} className="py-2.5 text-center font-mono text-xs font-bold uppercase bg-emerald-500/15 text-emerald-300 border-y border-emerald-400/40">— LUNCH &amp; MIDDAY BREAK (11:40 – 12:20) —</td></tr>}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === "calendar" && (
          <section className={`p-5 sm:p-8 space-y-5 ${glassCard}`}>
            <div className="flex justify-between items-center">
              <h1 className="font-black uppercase text-xl sm:text-2xl">MULTI-MONTH CALENDAR</h1>
              <LiquidSegmentGroup options={[{ value: 1, label: "1-MO" }, { value: 3, label: "3-MO HORIZON" }]} value={calendarHorizon} onChange={(v) => setCalendarHorizon(v as 1 | 3)} isDark={isDark} className="inline-flex gap-1" buttonClassName="px-3 py-1.5 font-mono text-xs font-bold" />
            </div>
            {Array.from({ length: calendarHorizon }).map((_, offset) => {
              const md = new Date(calendarCursor.year, calendarCursor.month + offset, 1);
              const cells = generateMonthGrid(md.getFullYear(), md.getMonth());
              return (
                <div key={offset} className="grid grid-cols-7 rounded-xl overflow-hidden border border-white/15">
                  {WEEKDAYS_SUN_SAT.map((wd) => <div key={wd} className="p-2 text-center font-mono text-[10px] font-bold border-r border-b border-white/10">{wd}</div>)}
                  {cells.map((c) => (
                    <button key={c.dateStr} onClick={() => { setSelectedCalendarDate(c.dateStr); setCalendarDayModalOpen(true); }} className="min-h-[115px] p-2 border-r border-b border-white/10 text-left flex flex-col justify-between">
                      <span className="font-mono text-xs font-bold">{c.dayNum}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </section>
        )}

        {activeTab === "routines" && (
          <section className={`p-5 sm:p-8 space-y-5 ${glassCard}`}>
            <div className="flex justify-between items-center">
              <h1 className="font-black uppercase text-xl">SUBJECT CATALOG &amp; ROUTINES</h1>
              <div className="flex gap-2">
                <button onClick={() => setSubjectModalOpen(true)} className={`px-3.5 py-2 font-mono text-xs font-bold uppercase border ${secondaryBtn}`}>ADD SUBJECT</button>
                <button onClick={() => setRoutineModalOpen(true)} className={`px-3.5 py-2 font-mono text-xs font-bold uppercase ${primaryBtn}`}>NEW ROUTINE</button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {subjectCatalog.map((s) => (
                <div key={s.name} className="px-3 py-1.5 rounded-none border border-white/20 flex items-center gap-2"><span className="font-bold text-xs uppercase">{s.name}</span></div>
              ))}
            </div>
          </section>
        )}

        {activeTab === "notes" && (
          <section className={`p-5 sm:p-8 space-y-5 ${glassCard}`}>
            <h1 className="font-black uppercase text-xl">NOTES &amp; SCRATCHPAD</h1>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!noteDraft.trim()) return;
                const ts = Date.now();
                mutateWorkspace((p) => ({ ...p, notes: [{ id: `note-${ts}`, text: noteDraft.trim(), category: noteDraftCat, subject: noteDraftSubject, pinned: false, createdAt: ts, updatedAt: ts }, ...p.notes] }));
                setNoteDraft("");
              }}
              className="space-y-3"
            >
              <textarea rows={3} value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} placeholder="Type random thoughts... organize later." className={`w-full p-4 ${inputSurface}`} />
              <div className="flex justify-between gap-2">
                <select value={noteDraftCat} onChange={(e) => setNoteDraftCat(e.target.value)} className={`px-3 py-2 font-mono text-xs ${inputSurface}`}>
                  <option value="Inbox">INBOX</option><option value="Study">STUDY</option><option value="Club">CLUB</option><option value="Idea">IDEA</option><option value="Archive">ARCHIVE</option>
                </select>
                <button type="submit" className={`px-5 py-2 font-mono text-xs font-bold uppercase ${primaryBtn}`}>CAPTURE NOTE</button>
              </div>
            </form>
            <LiquidSegmentGroup options={[{ value: "ALL", label: "ALL" }, { value: "Inbox", label: "INBOX" }, { value: "Study", label: "STUDY" }, { value: "Club", label: "CLUB" }, { value: "Idea", label: "IDEA" }, { value: "Archive", label: "ARCHIVE" }]} value={noteFilter} onChange={setNoteFilter} isDark={isDark} className="inline-flex gap-1" buttonClassName="px-3 py-1.5 font-mono text-[10px]" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {filteredNotes.map((n) => (
                <div key={n.id} className={`p-4 space-y-2 ${glassSubtle}`}>
                  <div className="font-mono text-[10px] uppercase text-violet-300">{n.category}</div>
                  <p className="text-sm whitespace-pre-wrap">{n.text}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      </div>

      <div className="lg:hidden fixed bottom-2 inset-x-2 z-40">
        <LiquidSegmentGroup options={navTabOptions} value={activeTab} onChange={setActiveTab} isDark={isDark} className="grid grid-cols-5 gap-1 shadow-2xl" buttonClassName="py-2.5 px-1 flex flex-col items-center gap-1 font-mono text-[9px] uppercase min-h-[52px]" renderLabel={(opt) => <span className="flex flex-col items-center gap-0.5">{opt.icon && <SvgIcon name={opt.icon} size={16} />}<span>{opt.mobileLabel}</span></span>} />
      </div>

      {/* Essential Modals */}
      {codeImportModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-3xl p-6 space-y-4 ${glassCard}`}>
            <h2 className="font-black uppercase text-xl">FLOWTIMETABLE-V1 IMPORTER</h2>
            <button onClick={() => setCodeImportText(buildImageScheduleMacroJson())} className="px-3.5 py-2 rounded-xl font-mono text-xs font-bold uppercase bg-amber-400 text-zinc-950">LOAD UPLOADED IMAGE SCHEDULE</button>
            <textarea rows={10} value={codeImportText} onChange={(e) => setCodeImportText(e.target.value)} className={`w-full p-3 font-mono text-xs ${inputSurface}`} />
            <div className="flex justify-end gap-2">
              <button onClick={() => setCodeImportModalOpen(false)} className={`px-4 py-2 font-mono text-xs border ${secondaryBtn}`}>CANCEL</button>
              <button onClick={() => { try { const p = JSON.parse(codeImportText); mutateWorkspace((prev) => ({ ...prev, timetableLocked: true, subjects: p.subjects || [], timetable: (p.timetable || []).map((s: Partial<TimetableSlot>, i: number) => ({ ...s, id: `tt-${Date.now()}-${i}` } as TimetableSlot)) })); setCodeImportModalOpen(false); } catch { /* ignore */ } }} className={`px-5 py-2 font-mono text-xs font-bold ${primaryBtn}`}>INGEST &amp; LOCK</button>
            </div>
          </div>
        </div>
      )}

      {dbModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-lg p-6 space-y-4 ${glassCard}`}>
            <h2 className="font-black uppercase text-xl">PERMANENT DATABASE STATUS ({dbStatus})</h2>
            {dbError && <div className="p-2.5 border border-rose-500/50 bg-rose-500/15 font-mono text-xs text-rose-300">{dbError}</div>}
            <div className="flex flex-wrap justify-between gap-2">
              <button onClick={() => { dirtyRef.current = true; setSaveTick((t) => t + 1); }} className={`px-3 py-2 font-mono text-xs border ${secondaryBtn}`}>SYNC NOW</button>
              <button onClick={() => forcePullFromCloud(false)} className={`px-3 py-2 font-mono text-xs border ${secondaryBtn}`}>PULL CLOUD</button>
              <button onClick={() => setDbModalOpen(false)} className={`px-4 py-2 font-mono text-xs border ${secondaryBtn}`}>CLOSE</button>
              <button onClick={() => { if (window.confirm("WIPE DATA?")) { mutateWorkspace(() => getEmptyWorkspace()); setDbModalOpen(false); } }} className="px-4 py-2 rounded-xl font-mono text-xs font-bold bg-rose-600 text-white">WIPE ALL DATA</button>
            </div>
          </div>
        </div>
      )}

      {termsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-lg p-6 space-y-4 ${glassCard}`}>
            <div className="flex justify-between"><h2 className="font-black uppercase text-xl">ACADEMIC TERMS</h2><button onClick={() => setTermsModalOpen(false)} className={`p-2 border ${secondaryBtn}`}><SvgIcon name="x" size={16} /></button></div>
            {workspace.terms.map((t) => (
              <div key={t.id} className="p-3 rounded-xl border border-white/10 flex justify-between items-center">
                <span className="font-bold text-sm uppercase">{t.name}</span>
                <button onClick={() => { mutateWorkspace((p) => ({ ...p, activeTermId: t.id, timetable: t.timetable, subjects: t.subjects })); setTermsModalOpen(false); }} className={`px-3 py-1 font-mono text-[10px] ${primaryBtn}`}>{t.id === workspace.activeTermId ? "ACTIVE" : "SWITCH"}</button>
              </div>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); if (!newTermName.trim()) return; const id = `term-${Date.now()}`; mutateWorkspace((p) => ({ ...p, activeTermId: id, terms: [...p.terms, { id, name: newTermName.trim().toUpperCase(), timetable: [], subjects: [] }], timetable: [], subjects: [] })); setNewTermName(""); setTermsModalOpen(false); }} className="flex gap-2">
              <input value={newTermName} onChange={(e) => setNewTermName(e.target.value)} placeholder="NEW TERM NAME" className={`flex-1 px-3 py-2 ${inputSurface}`} />
              <button type="submit" className={`px-4 py-2 font-mono text-xs font-bold ${primaryBtn}`}>START</button>
            </form>
          </div>
        </div>
      )}

      {linksModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-lg p-6 space-y-4 ${glassCard}`}>
            <div className="flex justify-between"><h2 className="font-black uppercase text-xl">EDIT QUICK DISPATCH LINKS</h2><button onClick={() => setLinksModalOpen(false)} className={`p-2 border ${secondaryBtn}`}><SvgIcon name="x" size={16} /></button></div>
            <form onSubmit={(e) => { e.preventDefault(); if (!newLinkLabel.trim() || !newLinkUrl.trim()) return; mutateWorkspace((p) => ({ ...p, quickLinks: [...p.quickLinks, { id: `ql-${Date.now()}`, label: newLinkLabel.trim().toUpperCase(), url: newLinkUrl.trim(), tone: newLinkTone }] })); setNewLinkLabel(""); setNewLinkUrl(""); }} className="space-y-2">
              <input value={newLinkLabel} onChange={(e) => setNewLinkLabel(e.target.value)} placeholder="LABEL" className={`w-full px-3 py-2 ${inputSurface}`} />
              <input value={newLinkUrl} onChange={(e) => setNewLinkUrl(e.target.value)} placeholder="https://..." className={`w-full px-3 py-2 ${inputSurface}`} />
              <select value={newLinkTone} onChange={(e) => setNewLinkTone(e.target.value as "rose" | "amber" | "sky")} className={`w-full px-3 py-2 ${inputSurface}`}><option value="sky">SKY</option><option value="amber">AMBER</option><option value="rose">ROSE</option></select>
              <button type="submit" className={`w-full py-2 font-mono text-xs font-bold ${primaryBtn}`}>ADD LINK</button>
            </form>
          </div>
        </div>
      )}

      {slotModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={(e) => { e.preventDefault(); if (!slotTitle.trim()) return; mutateWorkspace((p) => ({ ...p, timetable: [...p.timetable, { id: `tt-${Date.now()}`, title: slotTitle.trim(), entryType: slotEntryType, scope: slotScope, weekKey: slotScope === "this_week" ? currentWeekKey : undefined, day: slotDay, period: slotPeriod, startTime: slotStartTime, endTime: slotEndTime, room: slotRoom || `Period ${slotPeriod}` }] })); setSlotModalOpen(false); }} className={`w-full max-w-md p-6 space-y-4 ${glassCard}`}>
            <h2 className="font-black uppercase text-xl">ASSIGN CLASS / CLUB</h2>
            <input required value={slotTitle} onChange={(e) => setSlotTitle(e.target.value)} placeholder="TITLE *" className={`w-full px-3 py-2 ${inputSurface}`} />
            <input value={slotRoom} onChange={(e) => setSlotRoom(e.target.value)} placeholder="SPEC / ROOM" className={`w-full px-3 py-2 ${inputSurface}`} />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setSlotModalOpen(false)} className={`px-4 py-2 font-mono text-xs border ${secondaryBtn}`}>CANCEL</button><button type="submit" className={`px-5 py-2 font-mono text-xs font-bold ${primaryBtn}`}>SAVE</button></div>
          </form>
        </div>
      )}

      {eventModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={(e) => { e.preventDefault(); if (!evTitle.trim()) return; mutateWorkspace((p) => ({ ...p, events: [...p.events, { id: `ev-${Date.now()}`, title: evTitle.trim(), category: evCategory, date: evDate, time: evTime, subject: evSubject, description: "", weightPct: evWeightPct, completed: false }] })); setEventModalOpen(false); }} className={`w-full max-w-md p-6 space-y-3 ${glassCard}`}>
            <h2 className="font-black uppercase text-xl">LOG HW / EVENT / EXAM</h2>
            <select value={evCategory} onChange={(e) => setEvCategory(e.target.value as EventCategory)} className={`w-full px-3 py-2 font-mono text-xs ${inputSurface}`}>
              <option value="Homework">HOMEWORK</option><option value="Project">PROJECT</option><option value="Exam">EXAM</option><option value="General">OTHER</option>
            </select>
            <input required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder="TITLE *" className={`w-full px-3 py-2 ${inputSurface}`} />
            <div className="grid grid-cols-2 gap-2"><input type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} className={`px-3 py-2 ${inputSurface}`} /><input type="number" placeholder="WEIGHT %" value={evWeightPct} onChange={(e) => setEvWeightPct(e.target.value)} className={`px-3 py-2 ${inputSurface}`} /></div>
            <input value={evSubject} onChange={(e) => setEvSubject(e.target.value)} placeholder="SUBJECT" className={`w-full px-3 py-2 ${inputSurface}`} />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setEventModalOpen(false)} className={`px-4 py-2 font-mono text-xs border ${secondaryBtn}`}>CANCEL</button><button type="submit" className={`px-5 py-2 font-mono text-xs font-bold ${primaryBtn}`}>SAVE</button></div>
          </form>
        </div>
      )}

      {routineModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={(e) => { e.preventDefault(); if (!rtTitle.trim()) return; mutateWorkspace((p) => ({ ...p, routines: [...p.routines, { id: `rt-${Date.now()}`, title: rtTitle.trim(), sector: rtSector, subject: rtSubject, timeOfDay: rtTimeOfDay, energy: rtEnergy, recurrenceType: "daily", intervalValue: 1, daysOfWeek: [], weekIntervalDays: [], baseDate: todayStr, completedDates: [], skippedDates: [] }] })); setRoutineModalOpen(false); }} className={`w-full max-w-md p-6 space-y-3 ${glassCard}`}>
            <h2 className="font-black uppercase text-xl">NEW ROUTINE</h2>
            <input required value={rtTitle} onChange={(e) => setRtTitle(e.target.value)} placeholder="TITLE *" className={`w-full px-3 py-2 ${inputSurface}`} />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setRoutineModalOpen(false)} className={`px-4 py-2 font-mono text-xs border ${secondaryBtn}`}>CANCEL</button><button type="submit" className={`px-5 py-2 font-mono text-xs font-bold ${primaryBtn}`}>SAVE</button></div>
          </form>
        </div>
      )}

      {subjectModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={(e) => { e.preventDefault(); if (!subName.trim()) return; mutateWorkspace((p) => ({ ...p, subjects: [...p.subjects, { name: subName.trim() }] })); setSubjectModalOpen(false); }} className={`w-full max-w-md p-6 space-y-3 ${glassCard}`}>
            <h2 className="font-black uppercase text-xl">+ ADD SUBJECT</h2>
            <input required value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="NAME *" className={`w-full px-3 py-2 ${inputSurface}`} />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setSubjectModalOpen(false)} className={`px-4 py-2 font-mono text-xs border ${secondaryBtn}`}>CANCEL</button><button type="submit" className={`px-5 py-2 font-mono text-xs font-bold ${primaryBtn}`}>SAVE</button></div>
          </form>
        </div>
      )}

      {timetableCellModalOpen && activeTimetableCell && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-xl p-6 space-y-4 ${glassCard}`}>
            <div className="flex justify-between items-center">
              <div>
                <div className={`font-mono text-[10px] uppercase ${mutedText}`}>{activeTimetableCell.dayLabel} ({activeTimetableCell.dateStr}) • {activeTimetableCell.periodLabel}</div>
                <h2 className="font-black uppercase text-2xl">{activeTimetableCell.title}</h2>
              </div>
              <button onClick={() => setTimetableCellModalOpen(false)} className={`p-2 border ${secondaryBtn}`}><SvgIcon name="x" size={16} /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!evTitle.trim()) return;
                mutateWorkspace((p) => ({
                  ...p,
                  events: [
                    ...p.events,
                    { id: `ev-${Date.now()}`, title: evTitle.trim(), category: evCategory, date: activeTimetableCell.dateStr, time: activeTimetableCell.startTime, subject: activeTimetableCell.title, slotIds: activeTimetableCell.groupSlotIds, periodLabel: activeTimetableCell.periodLabel, description: "", completed: false },
                  ],
                }));
                setEvTitle("");
                setTimetableCellModalOpen(false);
              }}
              className="space-y-3"
            >
              <input required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder="HW / TASK FOR THIS DAY ONLY *" className={`w-full px-3 py-2 rounded-none ${inputSurface}`} />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setTimetableCellModalOpen(false)} className={`px-4 py-2 rounded-none font-mono text-xs border ${secondaryBtn}`}>CLOSE</button>
                <button type="submit" className={`px-4 py-2 rounded-none font-mono text-xs font-bold ${primaryBtn}`}>ASSIGN TO DAY</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {geminiModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl p-6 space-y-4 ${glassCard}`}>
            <div className="flex justify-between"><h2 className="font-black uppercase text-xl">DISCUSS WITH GEMINI</h2><button onClick={() => setGeminiModalOpen(false)} className={`p-2 border ${secondaryBtn}`}><SvgIcon name="x" size={16} /></button></div>
            <textarea readOnly rows={10} value={geminiBufferText} className={`w-full p-3 font-mono text-xs ${inputSurface}`} />
          </div>
        </div>
      )}

      {calendarDayModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-xl p-6 space-y-4 ${glassCard}`}>
            <div className="flex justify-between"><h2 className="font-black uppercase text-xl">DAY DOSSIER // {selectedCalendarDate}</h2><button onClick={() => setCalendarDayModalOpen(false)} className={`p-2 border ${secondaryBtn}`}><SvgIcon name="x" size={16} /></button></div>
          </div>
        </div>
      )}

      {subjectDossierModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-xl p-6 space-y-4 ${glassCard}`}>
            <div className="flex justify-between"><h2 className="font-black uppercase text-xl">{activeDossierSubject}</h2><button onClick={() => setSubjectDossierModalOpen(false)} className={`p-2 border ${secondaryBtn}`}><SvgIcon name="x" size={16} /></button></div>
          </div>
        </div>
      )}

      <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 space-y-2 pointer-events-none">
        {toasts.map((t) => <div key={t.id} className="p-3 rounded-xl border border-white/20 bg-zinc-900/90 font-mono text-xs uppercase">{t.message}</div>)}
      </div>
    </div>
  );
}

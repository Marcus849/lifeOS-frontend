import { useEffect, useState, type FormEvent } from "react";
import { getFiveYearTickDates, getLocalCalendarNoon, mapTimelinePosition } from "./measurement-chart-math";

export type QuestCompletion = {
  title: string;
  completedAt: string;
  kind: "quest" | "chapter";
};

type ReflectionEntry = {
  id: string;
  kind: "reflection" | "evidence";
  title: string;
  body: string;
  prompt: string;
  relatedQuest: string;
  createdAt: string;
  updatedAt: string;
  date?: string;
  category?: string;
  image?: string;
};

type DevelopmentArea = "Intellectual" | "Physical" | "Personal" | "Social" | "Creative";
type MeasurementPoint = { id: string; value: number; date: string };
const darkChartPlotLeft = 18;
type DevelopmentMeasurement = {
  id: string;
  name: string;
  area: DevelopmentArea;
  unit: string;
  direction: "higher" | "lower";
  method: "measured" | "self-assessed";
  startingValue: number;
  startingDate: string;
  goal: string;
  points: MeasurementPoint[];
};

export type RecordEvidence = {
  id: string;
  title: string;
  description: string;
  date: string;
  createdAt: string;
  mode: "TEXT" | "IMAGE";
  image?: string;
  category?: string;
  relatedGoal?: string;
};

type EvidenceItem = {
  id: string;
  source: "entry" | "record";
  kind: "reflection" | "memory" | "result";
  title: string;
  body: string;
  date: string;
  category?: string;
  relatedGoal?: string;
  image?: string;
};

type ProgressScreenProps = {
  view: "overview" | "evidence";
  userId: string;
  chapter: string;
  goal: string;
  progressPercent: number;
  completedQuestTitles: string[];
  completionHistory: QuestCompletion[];
  sparks: number;
  recordEntries?: RecordEvidence[];
  onAddMemory?: () => void;
  onAddResult?: () => void;
  onEditRecord?: (recordId: string) => void;
  onDeleteRecord?: (recordId: string) => void;
  onPersonalBest?: (event: { title: string; description: string; category: string; relatedGoal: string; date: string }) => void;
};

const developmentAreas: DevelopmentArea[] = ["Intellectual", "Physical", "Personal", "Social", "Creative"];

const reflectionPrompts = [
  "What did I learn?",
  "What challenged me, and how did I respond?",
  "What am I proud of?",
  "What could I do differently next time?",
  "What evidence shows that I've grown?",
];

const reflectionStorageKey = (userId: string) => `lifeos-reflections-${userId}`;
const measurementStorageKey = (userId: string) => `lifeos-measurements-${userId}`;

function isReflectionEntry(value: unknown): value is ReflectionEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<ReflectionEntry>;
  return typeof entry.id === "string"
    && (entry.kind === "reflection" || entry.kind === "evidence")
    && typeof entry.title === "string"
    && typeof entry.body === "string"
    && typeof entry.prompt === "string"
    && typeof entry.relatedQuest === "string"
    && typeof entry.createdAt === "string"
    && Number.isFinite(new Date(entry.createdAt).getTime())
    && typeof entry.updatedAt === "string"
    && Number.isFinite(new Date(entry.updatedAt).getTime())
    && (entry.date === undefined || typeof entry.date === "string")
    && (entry.category === undefined || typeof entry.category === "string")
    && (entry.image === undefined || typeof entry.image === "string");
}

function isMeasurementPoint(value: unknown): value is MeasurementPoint {
  if (!value || typeof value !== "object") return false;
  const point = value as Partial<MeasurementPoint>;
  return typeof point.id === "string"
    && typeof point.value === "number"
    && Number.isFinite(point.value)
    && typeof point.date === "string"
    && Number.isFinite(new Date(point.date).getTime());
}

function isDevelopmentMeasurement(value: unknown): value is DevelopmentMeasurement {
  if (!value || typeof value !== "object") return false;
  const measurement = value as Partial<DevelopmentMeasurement>;
  return typeof measurement.id === "string"
    && typeof measurement.name === "string"
    && developmentAreas.some((area) => area === measurement.area)
    && typeof measurement.unit === "string"
    && (measurement.direction === "higher" || measurement.direction === "lower")
    && (measurement.method === "measured" || measurement.method === "self-assessed")
    && typeof measurement.startingValue === "number"
    && Number.isFinite(measurement.startingValue)
    && typeof measurement.startingDate === "string"
    && Number.isFinite(new Date(measurement.startingDate).getTime())
    && typeof measurement.goal === "string"
    && Array.isArray(measurement.points)
    && measurement.points.every(isMeasurementPoint);
}

function loadReflections(userId: string) {
  try {
    const saved = window.localStorage.getItem(reflectionStorageKey(userId));
    if (!saved) return { entries: [] as ReflectionEntry[], error: "" };
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed) || !parsed.every(isReflectionEntry)) {
      throw new Error("Saved reflections have an unexpected format.");
    }
    return { entries: parsed, error: "" };
  } catch {
    return {
      entries: [] as ReflectionEntry[],
      error: "Your saved reflections couldn't be loaded. Check this browser's storage and try again.",
    };
  }
}

function loadMeasurements(userId: string) {
  try {
    const saved = window.localStorage.getItem(measurementStorageKey(userId));
    if (!saved) return { measurements: [] as DevelopmentMeasurement[], error: "" };
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed) || !parsed.every(isDevelopmentMeasurement)) {
      throw new Error("Saved measurements have an unexpected format.");
    }
    return { measurements: parsed, error: "" };
  } catch {
    return {
      measurements: [] as DevelopmentMeasurement[],
      error: "Your saved measurements couldn't be loaded. Check this browser's storage and try again.",
    };
  }
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(date));
}

function getMonthKey(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonth(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
}

function formatMeasurementValue(value: number, unit: string) {
  const formatted = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

function toLocalDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getLocalDateValue(value: string) {
  return toLocalDateInputValue(new Date(value));
}

function formatMeasurementAxisValue(value: number, full = false) {
  return new Intl.NumberFormat(undefined, full
    ? { maximumFractionDigits: 1 }
    : { maximumFractionDigits: 1, notation: "compact" }).format(value);
}

function formatMeasurementAxisDate(date: string, period: MeasurementPeriod) {
  return period === "1" || period === "5" || period === "30"
    ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(date))
    : new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" }).format(new Date(date));
}

function measurementImprovement(measurement: DevelopmentMeasurement, currentValue: number) {
  const difference = (currentValue - measurement.startingValue) * (measurement.direction === "higher" ? 1 : -1);
  const sign = difference > 0 ? "+" : "";
  if (measurement.method === "self-assessed") {
    return `${sign}${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(difference)} ${Math.abs(difference) === 1 ? "point" : "points"}`;
  }
  if (measurement.startingValue === 0) {
    return `${sign}${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(difference)}${measurement.unit ? ` ${measurement.unit}` : ""}`;
  }
  const percentage = difference / Math.abs(measurement.startingValue) * 100;
  return `${percentage > 0 ? "+" : ""}${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(percentage)}%`;
}

function getLatestMeasurementPoint(measurement: DevelopmentMeasurement) {
  let latest: MeasurementPoint | undefined;
  const today = toLocalDateInputValue();
  for (const point of measurement.points) {
    if (getLocalDateValue(point.date) <= today && (!latest || getMeasurementDatePosition(point.date) >= getMeasurementDatePosition(latest.date))) latest = point;
  }
  return latest;
}

function getLatestMeasurementValue(measurement: DevelopmentMeasurement) {
  return getLatestMeasurementPoint(measurement)?.value ?? measurement.startingValue;
}

type MeasurementChartPoint = { id: string; date: string; value: number; x: number; y: number };

type MeasurementPeriod = "1" | "5" | "7" | "30" | "90" | "180" | "ytd" | "365" | "730" | "1825" | "all";

function getMeasurementDatePosition(value: string) {
  return getLocalCalendarNoon(value);
}

function getMeasurementValueDomain(points: MeasurementPoint[]) {
  if (!points.length) return { min: 0, max: 1 };
  const min = Math.min(...points.map((point) => point.value));
  const max = Math.max(...points.map((point) => point.value));
  if (min !== max) return { min, max };
  const padding = Math.max(Math.abs(max) * .1, 1);
  return { min: max - padding, max: max + padding };
}

function getMeasurementPeriodBounds(period: MeasurementPeriod, now = new Date()) {
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const moveCalendar = (years: number, months: number) => {
    const targetMonth = new Date(startOfToday.getFullYear() + years, startOfToday.getMonth() + months, 1);
    const day = Math.min(startOfToday.getDate(), new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate());
    return new Date(targetMonth.getFullYear(), targetMonth.getMonth(), day).getTime();
  };
  const start = period === "all" ? 0
    : period === "ytd" ? new Date(now.getFullYear(), 0, 1).getTime()
      : period === "1" ? startOfToday.getTime()
        : period === "5" ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 4).getTime()
          : period === "30" ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).getTime()
        : period === "180" ? moveCalendar(0, -6)
          : period === "365" ? moveCalendar(-1, 0)
            : period === "1825" ? moveCalendar(-5, 0)
              : now.getTime() - Number(period) * 24 * 60 * 60 * 1000;
  const end = endOfToday;
  return { start, end };
}

function getMeasurementChartPoints(measurement: DevelopmentMeasurement, period: MeasurementPeriod, detail = false, now = new Date()) {
  const { start, end } = getMeasurementPeriodBounds(period, now);
  const points = measurement.points.filter((point) => {
    const time = getMeasurementDatePosition(point.date);
    return time >= start && time < end;
  });
  const startingTime = getMeasurementDatePosition(measurement.startingDate);
  if (startingTime >= start && startingTime < end) {
    if (!points.some((point) => point.date === measurement.startingDate && point.value === measurement.startingValue)) {
      points.push({ id: "baseline", value: measurement.startingValue, date: measurement.startingDate });
    }
  }
  points.sort((a, b) => {
    const timeDifference = getMeasurementDatePosition(a.date) - getMeasurementDatePosition(b.date);
    if (timeDifference) return timeDifference;
    const aIsBaseline = a.id === "baseline" || a.id.startsWith("measurement-baseline-");
    const bIsBaseline = b.id === "baseline" || b.id.startsWith("measurement-baseline-");
    return Number(bIsBaseline) - Number(aIsBaseline);
  });
  if (!points.length) return [];
  const { min, max } = getMeasurementValueDomain(points);
  const spread = max - min;
  const times = points.map((point) => getMeasurementDatePosition(point.date));
  const firstTime = period === "all" ? (times[0] ?? start) : start;
  const lastTime = period === "all" ? (times[times.length - 1] ?? end) : end;
  const timeSpread = lastTime - firstTime;
  return points.map((point, index) => ({
    ...point,
    x: detail
      ? mapTimelinePosition(times[index], firstTime, lastTime, darkChartPlotLeft, 100)
      : mapTimelinePosition(times[index], firstTime, lastTime, 4, 96),
    y: detail
      ? 78 - (point.value - min) / spread * 62
      : 54 - (point.value - min) / spread * 41,
  }));
}

function createChartPath(points: MeasurementChartPoint[]) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y} L ${points[0].x} ${points[0].y}`;
  return points.reduce((path, point, index) => {
    if (!index) return `M ${point.x} ${point.y}`;
    return `${path} L ${point.x} ${point.y}`;
  }, "");
}

function MeasurementChart({ measurement, period, onPeriodChange, detail = false }: {
  measurement: DevelopmentMeasurement;
  period: MeasurementPeriod;
  onPeriodChange?: (period: MeasurementPeriod) => void;
  detail?: boolean;
}) {
  const chartNow = new Date();
  const points = getMeasurementChartPoints(measurement, period, detail, chartNow);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const selectedPoint = points.find((point) => point.id === selectedPointId) ?? points[points.length - 1];
  const chartPath = createChartPath(points);
  const selectedLabel = selectedPoint ? formatMeasurementValue(selectedPoint.value, measurement.unit) : "";
  const selectedDate = selectedPoint
    ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(new Date(selectedPoint.date))
    : "";
  const tooltipWidth = detail
    ? Math.min(72, Math.max(34, (selectedLabel.length + selectedDate.length) * 2.9 + 6))
    : Math.min(86, Math.max(28, (selectedLabel.length + selectedDate.length) * 2.9 + 6));
  const tooltipX = selectedPoint ? Math.max(detail ? darkChartPlotLeft : 1, Math.min((detail ? 100 : 99) - tooltipWidth, selectedPoint.x - tooltipWidth / 2)) : 0;
  const tooltipY = 1;
  const darkRanges: { value: MeasurementPeriod; label: string }[] = [
    { value: "5", label: "5D" },
    { value: "30", label: "1M" },
    { value: "180", label: "6M" },
    { value: "ytd", label: "YTD" },
    { value: "365", label: "1Y" },
    { value: "1825", label: "5Y" },
    { value: "all", label: "Max" },
  ];
  const ranges = darkRanges;
  const valueDomain = getMeasurementValueDomain(points);
  const axisValues = [0, 1, 2, 3, 4].map((index) => valueDomain.max - (valueDomain.max - valueDomain.min) * index / 4);
  const periodBounds = getMeasurementPeriodBounds(period, chartNow);
  const axisStart = !points.length ? 0 : period === "all"
    ? getMeasurementDatePosition(points[0].date)
    : periodBounds.start;
  const axisEnd = period === "all" && points.length ? getMeasurementDatePosition(points[points.length - 1].date) : periodBounds.end;
  const axisLeft = darkChartPlotLeft;
  const axisRight = 100;
  const axisX = (time: number) => mapTimelinePosition(time, axisStart, axisEnd, axisLeft, axisRight);
  const dateTicks: { id: string; date: string; label: string; x: number }[] = [];
  if (detail && points.length) {
    const addTick = (date: Date, label: string, id: string) => {
      dateTicks.push({ id, date: date.toISOString(), label, x: axisX(date.getTime()) });
    };
    if (period === "all") {
      const start = new Date(points[0].date);
      const monthStart = new Date(start.getFullYear(), start.getMonth(), 1);
      dateTicks.push({
        id: "axis-start",
        date: monthStart.toISOString(),
        label: `Since ${new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" }).format(monthStart)}`,
        x: axisLeft,
      });
    } else if (period === "1") {
      const today = new Date(chartNow.getFullYear(), chartNow.getMonth(), chartNow.getDate(), 12);
      addTick(today, String(today.getDate()), "axis-today");
    } else if (period === "5") {
      const today = chartNow;
      const firstDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 4);
      for (let day = 0; day < 5; day += 1) {
        // Measurement entries are stored at local noon; center each date tick on that same day position.
        const date = new Date(firstDay.getFullYear(), firstDay.getMonth(), firstDay.getDate() + day, 12);
        addTick(date, String(date.getDate()), `axis-day-${day}`);
      }
    } else if (period === "30") {
      const dateEnd = new Date(chartNow.getFullYear(), chartNow.getMonth(), chartNow.getDate(), 12).getTime();
      [0, .5, 1].forEach((fraction, index) => {
        const date = new Date(axisStart + (dateEnd - axisStart) * fraction);
        addTick(date, new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(date), `axis-month-day-${index}`);
      });
    } else if (period === "180") {
      [-4, -2, 0].forEach((offset) => {
        const date = new Date(chartNow.getFullYear(), chartNow.getMonth() + offset, 1);
        addTick(date, new Intl.DateTimeFormat(undefined, { month: "short" }).format(date), `axis-6m-${date.getFullYear()}-${date.getMonth()}`);
      });
    } else if (period === "ytd" || period === "365") {
        const start = period === "ytd" ? new Date(chartNow.getFullYear(), 0, 1).getTime() : axisStart;
      [0, .5, 1].forEach((fraction, index) => {
        const date = new Date(start + (axisEnd - start) * fraction);
        const label = period === "365"
          ? new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" }).format(date)
          : new Intl.DateTimeFormat(undefined, { month: "short" }).format(date);
        addTick(date, label, `axis-${period}-${index}`);
      });
    } else if (period === "1825") {
      const lastYear = chartNow.getFullYear();
      const firstYear = new Date(axisStart).getFullYear() + 1;
      for (const date of getFiveYearTickDates(firstYear, lastYear)) {
        const year = date.getFullYear();
        addTick(date, String(year), `axis-year-${year}`);
      }
    } else {
      const date = new Date(axisStart);
      addTick(date, new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(date), "axis-date-start");
    }
  }
  return (
    <div className={`measurement-chart-wrap${detail ? " measurement-chart-wrap--detail" : ""}`}>
      {detail && onPeriodChange && <div className="measurement-chart-ranges" role="group" aria-label="Chart time range">
        {ranges.map((range) => <button key={range.value} type="button" aria-pressed={period === range.value} onClick={() => onPeriodChange(range.value)}>{range.label}</button>)}
      </div>}
      <svg className="measurement-chart" viewBox={detail ? "0 0 100 80" : "0 0 100 64"} role="group" aria-label={`${measurement.name} history chart. Tap the chart to inspect the nearest reading.`} onPointerDown={(event) => {
        if (!points.length) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        const chartX = ((event.clientX - bounds.left) / bounds.width) * 100;
        const nearest = points.reduce((best, point) => Math.abs(point.x - chartX) < Math.abs(best.x - chartX) ? point : best);
        setSelectedPointId(nearest.id);
      }}>
        {(detail ? [16, 31.5, 47, 62.5, 78] : [10, 21, 32, 43, 54]).map((y) => <line key={y} className="measurement-chart-gridline" x1={detail ? darkChartPlotLeft : 0} y1={y} x2={100} y2={y} />)}
        {detail && dateTicks.map((tick) => <line key={`grid-${tick.id}`} className="measurement-chart-v-gridline" x1={tick.x} y1="16" x2={tick.x} y2="79" />)}
        {selectedPoint && <line className="measurement-chart-crosshair" x1={selectedPoint.x} y1={tooltipY + 7.6} x2={selectedPoint.x} y2={detail ? 78 : 54} />}
        {chartPath && <path className="measurement-chart-line" d={chartPath} />}
        {selectedPoint && <g className={`measurement-chart-tooltip${detail ? " measurement-chart-tooltip--detail" : ""}`} aria-live="polite" pointerEvents="none">
          <rect x={tooltipX} y={tooltipY} width={tooltipWidth} height="7.6" rx="1.2" />
          <text x={tooltipX + 2} y={tooltipY + 5.8} className="measurement-chart-tooltip-value" fontFamily="Arial, Helvetica, sans-serif" fontSize="6.2" style={{ fontFamily: "Arial, Helvetica, sans-serif", fontSize: "6.2px", fontWeight: 500 }}>
            <tspan>{selectedLabel}</tspan><tspan dx="2.5" className="measurement-chart-tooltip-date" style={{ fontFamily: "Arial, Helvetica, sans-serif", fontSize: "6.2px", fontWeight: 400 }}>{selectedDate}</tspan>
          </text>
        </g>}
        {detail && <g className="measurement-chart-y-axis" aria-hidden="true">
          {[16, 31.5, 47, 62.5, 78].map((y, index) => <text key={y} x={darkChartPlotLeft} y={y + .5} textAnchor="end">{formatMeasurementAxisValue(axisValues[index], true)}</text>)}
        </g>}
        {points.map((point) => <g
          key={point.id}
          className={`measurement-chart-point${point.id === selectedPoint?.id ? " is-selected" : ""}`}
          role="button"
          tabIndex={0}
          aria-label={`${formatMeasurementValue(point.value, measurement.unit)}, ${formatDate(point.date)}`}
          aria-pressed={point.id === selectedPoint?.id}
          onClick={() => setSelectedPointId(point.id)}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedPointId(point.id); } }}
        >
          <circle className="measurement-chart-hit-area" cx={point.x} cy={point.y} r="4.5" />
          <circle className="measurement-chart-dot" cx={point.x} cy={point.y} r="1.25" />
        </g>)}
      </svg>
      {detail && <div className={`measurement-chart-axis${period === "all" ? " measurement-chart-axis--max" : ""}${period === "1825" ? " measurement-chart-axis--years" : ""}`}>{dateTicks.map((point, index) => <span key={`${point.id}-${index}`} style={{ left: `${point.x}%` }}>{point.label}</span>)}{!points.length && <span>No readings in this range</span>}</div>}
    </div>
  );
}

function SparkIcon({ className = "spark-icon" }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C13.2 8.4 15.6 10.8 24 12 15.6 13.2 13.2 15.6 12 24 10.8 15.6 8.4 13.2 0 12 8.4 10.8 10.8 8.4 12 0Z" fill="currentColor" /></svg>;
}

export default function ProgressScreen({
  view,
  userId,
  chapter,
  goal,
  progressPercent,
  completedQuestTitles,
  completionHistory,
  sparks,
  recordEntries = [],
  onAddMemory,
  onAddResult,
  onEditRecord,
  onDeleteRecord,
  onPersonalBest,
}: ProgressScreenProps) {
  const [initialData] = useState(() => loadReflections(userId));
  const [entries, setEntries] = useState(initialData.entries);
  const [storageError, setStorageError] = useState(initialData.error);
  const [initialMeasurementData] = useState(() => loadMeasurements(userId));
  const [measurements, setMeasurements] = useState(initialMeasurementData.measurements);
  const [measurementError, setMeasurementError] = useState(initialMeasurementData.error);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [measurementFormOpen, setMeasurementFormOpen] = useState(false);
  const [editingMeasurementId, setEditingMeasurementId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [measurementName, setMeasurementName] = useState("");
  const [measurementArea, setMeasurementArea] = useState<DevelopmentArea>("Personal");
  const [measurementUnit, setMeasurementUnit] = useState("");
  const [measurementStartingValue, setMeasurementStartingValue] = useState("");
  const [measurementCurrentValue, setMeasurementCurrentValue] = useState("");
  const [measurementDirection, setMeasurementDirection] = useState<"higher" | "lower">("higher");
  const [measurementMethod, setMeasurementMethod] = useState<"measured" | "self-assessed">("measured");
  const [measurementStartingDate, setMeasurementStartingDate] = useState(() => toLocalDateInputValue());
  const [measurementDate, setMeasurementDate] = useState(() => toLocalDateInputValue());
  const [measurementPeriod, setMeasurementPeriod] = useState<MeasurementPeriod>("all");
  const [reviewMonth, setReviewMonth] = useState(() => getMonthKey(new Date()));
  const [selectedArea, setSelectedArea] = useState<DevelopmentArea | "All">("All");
  const [overviewLevel, setOverviewLevel] = useState<"summary" | "area" | "measurement" | "history">("summary");
  const [selectedMeasurementId, setSelectedMeasurementId] = useState("");
  const [kind, setKind] = useState<ReflectionEntry["kind"]>("reflection");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [prompt, setPrompt] = useState("");
  const [relatedQuest, setRelatedQuest] = useState("");
  const [reflectionDate, setReflectionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reflectionCategory, setReflectionCategory] = useState<DevelopmentArea | "">("");
  const [reflectionImage, setReflectionImage] = useState("");
  const [notice, setNotice] = useState("");
  const todayMeasurementDate = toLocalDateInputValue();

  const sortedHistory = [...completionHistory].sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  const sortedMeasurements = [...measurements].sort((a, b) => a.name.localeCompare(b.name));
  const selectedMeasurement = measurements.find((measurement) => measurement.id === selectedMeasurementId);
  const selectedMeasurementFutureCount = selectedMeasurement
    ? selectedMeasurement.points.filter((point) => getLocalDateValue(point.date) > todayMeasurementDate).length
      + (getLocalDateValue(selectedMeasurement.startingDate) > todayMeasurementDate ? 1 : 0)
    : 0;
  const areaMeasurements = selectedArea === "All"
    ? sortedMeasurements
    : sortedMeasurements.filter((measurement) => measurement.area === selectedArea);
  const evidenceItems: EvidenceItem[] = [
    ...entries.map((entry) => ({
      id: entry.id,
      source: "entry" as const,
      kind: entry.kind === "evidence" ? "result" as const : "reflection" as const,
      title: entry.title,
      body: entry.body,
      date: entry.date ?? entry.createdAt,
      category: entry.category,
      relatedGoal: entry.relatedQuest,
      image: entry.image,
    })),
    ...recordEntries.map((record) => ({
      id: record.id,
      source: "record" as const,
      kind: record.mode === "IMAGE" ? "memory" as const : "result" as const,
      title: record.title,
      body: record.description,
      date: record.date || record.createdAt,
      category: record.category,
      relatedGoal: record.relatedGoal,
      image: record.image,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const sortedReflections = entries.filter((entry) => entry.kind === "reflection").sort((a, b) => (b.date ?? b.createdAt).localeCompare(a.date ?? a.createdAt));
  const sortedResults = entries.filter((entry) => entry.kind === "evidence").sort((a, b) => (b.date ?? b.createdAt).localeCompare(a.date ?? a.createdAt));
  const sortedMemories = recordEntries.filter((record) => record.mode === "IMAGE").sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  const sortedRecordResults = recordEntries.filter((record) => record.mode !== "IMAGE").sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  const measurementBestValue = selectedMeasurement
    ? selectedMeasurement.direction === "higher"
      ? Math.max(...selectedMeasurement.points.map((point) => point.value), selectedMeasurement.startingValue)
      : Math.min(...selectedMeasurement.points.map((point) => point.value), selectedMeasurement.startingValue)
    : undefined;
  const relatedEvidence = selectedMeasurement
    ? evidenceItems.filter((item) => item.relatedGoal === `Goal: ${selectedMeasurement.goal}` || item.relatedGoal === selectedMeasurement.goal)
    : [];
  const relatedMilestones = selectedMeasurement?.goal === goal ? sortedHistory : [];
  const reviewMonthOptions = [...new Set([
    getMonthKey(new Date()),
    reviewMonth,
    ...completionHistory.map((item) => getMonthKey(item.completedAt)),
    ...entries.map((entry) => getMonthKey(entry.date ?? entry.createdAt)),
    ...measurements.flatMap((measurement) => [
      getMonthKey(measurement.startingDate),
      ...measurement.points.map((point) => getMonthKey(point.date)),
    ]),
  ])].sort((a, b) => b.localeCompare(a));
  const reviewMonthCompletions = completionHistory.filter((item) => getMonthKey(item.completedAt) === reviewMonth);
  const reviewMonthEntries = entries.filter((entry) => getMonthKey(entry.date ?? entry.createdAt) === reviewMonth);
  const reviewMonthReadings = measurements.flatMap((measurement) => measurement.points
    .filter((point) => getMonthKey(point.date) === reviewMonth)
    .map((point) => ({ measurement, point })))
    .sort((a, b) => b.point.date.localeCompare(a.point.date));
  const personalBests = measurements.map((measurement) => {
    const bestValue = measurement.direction === "higher"
      ? Math.max(...measurement.points.map((point) => point.value), measurement.startingValue)
      : Math.min(...measurement.points.map((point) => point.value), measurement.startingValue);
    const currentPoint = getLatestMeasurementPoint(measurement);
    const improved = (bestValue - measurement.startingValue) * (measurement.direction === "higher" ? 1 : -1) > 0;
    return improved ? { measurement, bestValue, currentPoint } : null;
  }).filter((item): item is NonNullable<typeof item> => item !== null);

  useEffect(() => {
    if (!formOpen && !measurementFormOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFormOpen(false);
        setMeasurementFormOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [formOpen, measurementFormOpen]);

  const openNewEntry = (entryKind: ReflectionEntry["kind"], selectedPrompt = "") => {
    setEditingId(null);
    setKind(entryKind);
    setTitle("");
    setBody("");
    setPrompt(selectedPrompt);
    setRelatedQuest("");
    setReflectionDate(new Date().toISOString().slice(0, 10));
    setReflectionCategory("");
    setReflectionImage("");
    setNotice("");
    setFormOpen(true);
  };

  const openEditEntry = (entry: ReflectionEntry) => {
    setEditingId(entry.id);
    setKind(entry.kind);
    setTitle(entry.title);
    setBody(entry.body);
    setPrompt(entry.prompt);
    setRelatedQuest(entry.relatedQuest);
    setReflectionDate(entry.date ?? entry.createdAt.slice(0, 10));
    setReflectionCategory(developmentAreas.find((area) => area === entry.category) ?? "");
    setReflectionImage(entry.image ?? "");
    setNotice("");
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const saveEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim() || !body.trim()) return;

    const now = new Date().toISOString();
    const existingEntry = entries.find((entry) => entry.id === editingId);
    const nextEntry: ReflectionEntry = {
      id: existingEntry?.id ?? `reflection-${globalThis.crypto.randomUUID()}`,
      kind,
      title: title.trim(),
      body: body.trim(),
      prompt,
      relatedQuest,
      createdAt: existingEntry?.createdAt ?? now,
      updatedAt: now,
      date: reflectionDate,
      category: reflectionCategory || undefined,
      image: reflectionImage || undefined,
    };
    const nextEntries = existingEntry
      ? entries.map((entry) => entry.id === existingEntry.id ? nextEntry : entry)
      : [...entries, nextEntry];

    setSaving(true);
    try {
      window.localStorage.setItem(reflectionStorageKey(userId), JSON.stringify(nextEntries));
      setEntries(nextEntries);
      setStorageError("");
      setNotice(editingId ? "Your reflection has been updated." : "Your entry has been saved.");
      closeForm();
    } catch {
      setStorageError("This entry couldn't be saved. Your browser may be out of storage space.");
    } finally {
      setSaving(false);
    }
  };

  const deleteMeasurementPoint = (measurement: DevelopmentMeasurement, point: MeasurementPoint) => {
    if (point.id.startsWith("measurement-baseline-")) return;
    if (!window.confirm(`Delete the ${formatMeasurementValue(point.value, measurement.unit)} reading from ${formatDate(point.date)}? This can't be undone.`)) return;
    const updatedMeasurement = {
      ...measurement,
      points: measurement.points.filter((current) => current.id !== point.id),
    };
    const nextMeasurements = measurements.map((current) => current.id === measurement.id ? updatedMeasurement : current);
    try {
      window.localStorage.setItem(measurementStorageKey(userId), JSON.stringify(nextMeasurements));
      setMeasurements(nextMeasurements);
      setMeasurementError("");
      if (selectedMeasurementId === measurement.id) {
        setSelectedMeasurementId("");
        setOverviewLevel("summary");
      }
    } catch {
      setMeasurementError("This reading couldn't be deleted. Check this browser's storage and try again.");
    }
  };

  const deleteEntry = (entry: ReflectionEntry) => {
    if (!window.confirm(`Delete "${entry.title}"? This can't be undone.`)) return;
    const nextEntries = entries.filter((current) => current.id !== entry.id);
    try {
      window.localStorage.setItem(reflectionStorageKey(userId), JSON.stringify(nextEntries));
      setEntries(nextEntries);
      setStorageError("");
      setNotice("Your entry was deleted.");
    } catch {
      setStorageError("This entry couldn't be deleted. Please check this browser's storage and try again.");
    }
  };

  const handleReflectionImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setReflectionImage(reader.result);
      else setStorageError("This attachment couldn't be read. Please choose another image.");
    };
    reader.onerror = () => setStorageError("This attachment couldn't be read. Please choose another image.");
    reader.readAsDataURL(file);
  };

  const openNewMeasurement = () => {
    setEditingMeasurementId(null);
    setMeasurementName("");
    setMeasurementArea(selectedArea === "All" ? "Personal" : selectedArea);
    setMeasurementUnit("");
    setMeasurementStartingValue("");
    setMeasurementCurrentValue("");
    setMeasurementDirection("higher");
    setMeasurementMethod("measured");
    const today = toLocalDateInputValue();
    setMeasurementStartingDate(today);
    setMeasurementDate(today);
    setMeasurementError("");
    setMeasurementFormOpen(true);
  };

  const openMeasurementUpdate = (measurement: DevelopmentMeasurement) => {
    const latestPoint = getLatestMeasurementPoint(measurement);
    setEditingMeasurementId(measurement.id);
    setMeasurementName(measurement.name);
    setMeasurementArea(measurement.area);
    setMeasurementUnit(measurement.unit);
    setMeasurementStartingValue(String(measurement.startingValue));
    setMeasurementCurrentValue(String(latestPoint?.value ?? measurement.startingValue));
    setMeasurementDirection(measurement.direction);
    setMeasurementMethod(measurement.method);
    setMeasurementStartingDate(getLocalDateValue(measurement.startingDate));
    setMeasurementDate(toLocalDateInputValue());
    setMeasurementError("");
    setMeasurementFormOpen(true);
  };

  const saveMeasurement = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = measurementName.trim();
    const unit = measurementMethod === "self-assessed" ? "points" : measurementUnit.trim();
    const currentValue = Number(measurementCurrentValue);
    const startingValue = Number(measurementStartingValue);
    const existing = measurements.find((measurement) => measurement.id === editingMeasurementId);
    if (!name || !measurementCurrentValue.trim() || !Number.isFinite(currentValue) || !measurementDate) return;
    if (!editingMeasurementId && (!measurementStartingValue.trim() || !Number.isFinite(startingValue) || !measurementStartingDate)) return;
    if (measurementDate > todayMeasurementDate) {
      setMeasurementError("A reading date can't be in the future. Choose today or an earlier date.");
      return;
    }
    if (!editingMeasurementId && measurementStartingDate > todayMeasurementDate) {
      setMeasurementError("A starting date can't be in the future. Choose today or an earlier date.");
      return;
    }
    const baselineDate = existing ? getLocalDateValue(existing.startingDate) : measurementStartingDate;
    if (measurementDate < baselineDate) {
      setMeasurementError("The current reading date can't be earlier than the starting date.");
      return;
    }

    const newPoint: MeasurementPoint = {
      id: `measurement-point-${globalThis.crypto.randomUUID()}`,
      value: currentValue,
      date: new Date(`${measurementDate}T12:00:00`).toISOString(),
    };
    let nextMeasurements: DevelopmentMeasurement[];
    let personalBestEvent: { title: string; description: string; category: string; relatedGoal: string; date: string } | null = null;

    if (existing) {
      const previousBest = existing.direction === "higher"
        ? Math.max(...existing.points.map((point) => point.value), existing.startingValue)
        : Math.min(...existing.points.map((point) => point.value), existing.startingValue);
      const surpassedPreviousBest = (currentValue - previousBest) * (existing.direction === "higher" ? 1 : -1) > 0;
      const updatedMeasurement = { ...existing, points: [...existing.points, newPoint] };
      nextMeasurements = measurements.map((measurement) => measurement.id === existing.id ? updatedMeasurement : measurement);
      if (surpassedPreviousBest) {
        personalBestEvent = {
          title: `New personal best · ${existing.name}`,
          description: `Recorded ${formatMeasurementValue(currentValue, existing.unit)}, surpassing the previous best of ${formatMeasurementValue(previousBest, existing.unit)}.`,
          category: existing.area,
          relatedGoal: existing.goal,
          date: measurementDate,
        };
      }
    } else {
      const startDate = new Date(`${measurementStartingDate}T12:00:00`).toISOString();
      const measurement: DevelopmentMeasurement = {
        id: `measurement-${globalThis.crypto.randomUUID()}`,
        name,
        area: measurementArea,
        unit,
        direction: measurementDirection,
        method: measurementMethod,
        startingValue,
        startingDate: startDate,
        goal,
        points: [{
          id: `measurement-baseline-${globalThis.crypto.randomUUID()}`,
          value: startingValue,
          date: startDate,
        }],
      };
      if (currentValue !== startingValue || measurementDate !== measurementStartingDate) {
        measurement.points.push(newPoint);
      }
      nextMeasurements = [...measurements, measurement];
      const improved = (currentValue - startingValue) * (measurementDirection === "higher" ? 1 : -1) > 0;
      if (improved) {
        personalBestEvent = {
          title: `New personal best · ${name}`,
          description: `Recorded ${formatMeasurementValue(currentValue, unit)}, improving on the starting value of ${formatMeasurementValue(startingValue, unit)}.`,
          category: measurementArea,
          relatedGoal: goal,
          date: measurementDate,
        };
      }
    }

    setSaving(true);
    try {
      window.localStorage.setItem(measurementStorageKey(userId), JSON.stringify(nextMeasurements));
      setMeasurements(nextMeasurements);
      if (measurementPeriod !== "all") {
        const bounds = getMeasurementPeriodBounds(measurementPeriod);
        const readingPosition = getMeasurementDatePosition(newPoint.date);
        if (readingPosition < bounds.start || readingPosition >= bounds.end) setMeasurementPeriod("all");
      }
      setMeasurementError("");
      setMeasurementFormOpen(false);
      if (personalBestEvent) onPersonalBest?.(personalBestEvent);
    } catch {
      setMeasurementError("This measurement couldn't be saved. Check this browser's storage and try again.");
    } finally {
      setSaving(false);
    }
  };

  const deleteMeasurement = (measurement: DevelopmentMeasurement) => {
    if (!window.confirm(`Delete the measurement history for "${measurement.name}"? This can't be undone.`)) return;
    const nextMeasurements = measurements.filter((current) => current.id !== measurement.id);
    try {
      window.localStorage.setItem(measurementStorageKey(userId), JSON.stringify(nextMeasurements));
      setMeasurements(nextMeasurements);
      setMeasurementError("");
    } catch {
      setMeasurementError("This measurement couldn't be deleted. Check this browser's storage and try again.");
    }
  };

  return (
    <div className={`progress-content progress-content--${view}`}>
      {view === "overview" && (
        <section className={`progress-overview progress-overview--${overviewLevel}`}>
          {overviewLevel === "summary" && (
            <>
              <section className="overview-level-card" data-tutorial-target="records-level" aria-label={`Level ${Math.floor(sparks / 100) + 1}; ${sparks % 100} of 100 Sparks to the next level`}>
                <div className="overview-level-copy">
                  <h2 className="overview-level-heading"><span style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}>Level</span><strong style={{ fontFamily: "'DM Sans', sans-serif" }}>{Math.floor(sparks / 100) + 1}</strong></h2>
                  <div className="overview-sparks-line"><span><SparkIcon /> {sparks} Sparks</span><span>{sparks % 100}/100 to next level</span></div>
                  <div className="overview-sparks-track" role="progressbar" aria-label="Progress to next level" aria-valuenow={sparks % 100} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${sparks % 100}%` }} /></div>
                </div>
              </section>

              <section className="growth-overview-card">
                <span className="progress-kicker">CURRENT CHAPTER</span>
                <h3>{chapter}</h3>
                <p className="growth-goal">Your goal: <strong>{goal}</strong></p>
                <div className="growth-progress-label"><span>Overall journey</span><strong>{progressPercent}%</strong></div>
                <div className="growth-progress-track" role="progressbar" aria-label="Overall journey progress" aria-valuenow={progressPercent} aria-valuemax={100}>
                  <span style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }} />
                </div>
              </section>

              <div className="growth-stat-grid">
                <article className="growth-stat-card"><strong>{completedQuestTitles.length}</strong><span>Quests completed</span></article>
                <article className="growth-stat-card"><strong>{measurements.length}</strong><span>Measures recorded</span></article>
              </div>

              <section className="development-section" aria-labelledby="development-title">
                <div className="development-heading">
                  <h3 id="development-title">Development measurements</h3>
                  <button type="button" className="measurement-add-button" onClick={openNewMeasurement}>+ Record a measure</button>
                </div>
                <div className="development-area-filters" role="group" aria-label="Filter measurements by development area">
                  <button type="button" className={selectedArea === "All" ? "active" : ""} aria-pressed={selectedArea === "All"} onClick={() => setSelectedArea("All")}>All <span>{measurements.length}</span></button>
                  {developmentAreas.map((area) => {
                    const count = measurements.filter((measurement) => measurement.area === area).length;
                    return <button key={area} type="button" className={selectedArea === area ? "active" : ""} aria-pressed={selectedArea === area} onClick={() => setSelectedArea(area)}>{area} <span>{count}</span></button>;
                  })}
                </div>
                {measurementError && <p className="progress-storage-error" role="alert">{measurementError}</p>}
                {areaMeasurements.length ? (
                  <div className="measurement-list">
                    {areaMeasurements.map((measurement) => {
                      const currentValue = getLatestMeasurementValue(measurement);
                      const latestPoint = getLatestMeasurementPoint(measurement);
                      return (
                        <article className="measurement-card" key={measurement.id}>
                          <div className="measurement-card-top">
                            <span>{measurement.area}</span>
                          </div>
                          <h4>{measurement.name}</h4>
                          <div className="measurement-summary">
                            <span className="measurement-change-label">CHANGE SINCE START</span>
                            <strong>{measurementImprovement(measurement, currentValue)}</strong>
                          </div>
                          <div className="measurement-card-action-row"><button type="button" onClick={() => openMeasurementUpdate(measurement)}>+ Add a reading</button></div>
                          <MeasurementChart measurement={measurement} period="all" />
                          <div className="measurement-current-readout"><span>NOW</span><strong>{formatMeasurementValue(currentValue, measurement.unit)}</strong></div>
                          <div className="measurement-comparison">
                            <span><small>STARTING VALUE</small><strong>{formatMeasurementValue(measurement.startingValue, measurement.unit)}</strong><time>{formatDate(measurement.startingDate)}</time></span>
                            <span><small>CURRENT VALUE</small><strong>{formatMeasurementValue(currentValue, measurement.unit)}</strong><time>{latestPoint ? formatDate(latestPoint.date) : formatDate(measurement.startingDate)}</time></span>
                          </div>
                          <details className="measurement-history-details">
                            <summary>{measurement.points.length} {measurement.points.length === 1 ? "reading" : "readings"} saved</summary>
                            <div className="measurement-history-content"><ol>
                              {measurement.points.map((point, index) => ({ point, index })).sort((a, b) => new Date(b.point.date).getTime() - new Date(a.point.date).getTime() || b.index - a.index).map(({ point }) => (
                                <li key={point.id}>
                                  <span>{formatMeasurementValue(point.value, measurement.unit)}</span>
                                  <time>{formatDate(point.date)}</time>
                                  {!point.id.startsWith("measurement-baseline-") && <button type="button" onClick={() => deleteMeasurementPoint(measurement, point)} aria-label={`Delete ${measurement.name} reading from ${formatDate(point.date)}`}>Remove</button>}
                                </li>
                              ))}
                            </ol></div>
                          </details>
                          <button type="button" className="measurement-open-button" aria-label={`View full details for ${measurement.name}`} onClick={() => {
                            setSelectedArea(measurement.area);
                            setSelectedMeasurementId(measurement.id);
                            setOverviewLevel("measurement");
                          }}>View full details</button>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="development-empty-state">
                    <h4>{measurements.length ? `No ${selectedArea} measurements yet` : "Start by recording where you are today."}</h4>
                    <p>{measurements.length ? "Choose another area or record a measure here." : "A starting point will make future progress easier to see."}</p>
                    <button type="button" onClick={openNewMeasurement}>{measurements.length ? "Record a measure" : "Record a baseline"}</button>
                  </div>
                )}
              </section>

              {personalBests.length > 0 && (
                <section className="progress-history-card">
                  <div className="progress-card-heading"><h3>Personal bests</h3></div>
                  <ul className="personal-best-list">
                    {personalBests.map(({ measurement, bestValue, currentPoint }) => (
                      <li key={measurement.id}>
                        <span>{measurement.area}<small>{measurement.name}</small></span>
                        <strong>{formatMeasurementValue(bestValue, measurement.unit)}<time>{currentPoint ? formatDate(currentPoint.date) : ""}</time></strong>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

            </>
          )}

          {overviewLevel === "area" && (
            <>
              <button type="button" className="overview-back-button" onClick={() => setOverviewLevel("summary")}>← Growth overview</button>
              <header className="overview-detail-heading">
                <span className="progress-kicker">DEVELOPMENT AREA</span>
                <h2>{selectedArea}</h2>
                <p>Your measures and moments in this area.</p>
              </header>
              {measurementError && <p className="progress-storage-error" role="alert">{measurementError}</p>}
              <div className="area-detail-actions">
                <button type="button" className="measurement-add-button" onClick={openNewMeasurement}>+ Record a measure</button>
              </div>
              {areaMeasurements.length > 0 ? (
                <section className="area-measure-list" aria-label={`${selectedArea} measurements`}>
                  {areaMeasurements.map((measurement) => (
                    <button
                      type="button"
                      className="area-measure-row"
                      key={measurement.id}
                      onClick={() => {
                        setSelectedMeasurementId(measurement.id);
                        setOverviewLevel("measurement");
                      }}
                    >
                      <span><strong>{measurement.name}</strong><small>{formatMeasurementValue(getLatestMeasurementValue(measurement), measurement.unit)} now</small></span>
                      <span><strong>{measurementImprovement(measurement, getLatestMeasurementValue(measurement))}</strong><small>since starting</small></span>
                      <span className="area-measure-arrow" aria-hidden="true">→</span>
                    </button>
                  ))}
                </section>
              ) : (
                <div className="overview-empty-detail">
                  <p>Start by recording where you are today in {selectedArea.toLowerCase()}.</p>
                  <button type="button" onClick={openNewMeasurement}>Record a measure</button>
                </div>
              )}
              <section className="area-related-section">
                <h3>Related moments</h3>
                {evidenceItems.filter((item) => item.category === selectedArea).slice(0, 3).map((item) => (
                  <article className="overview-related-item" key={`${item.source}-${item.id}`}>
                    <span>{item.kind === "reflection" ? "Reflection" : item.kind === "memory" ? "Memory" : "Result"}</span>
                    <strong>{item.title}</strong>
                    <time>{formatDate(item.date)}</time>
                  </article>
                ))}
                {!evidenceItems.some((item) => item.category === selectedArea) && <p className="overview-soft-note">Reflections and evidence connected to this area will appear here.</p>}
              </section>
              <button type="button" className="overview-history-link" onClick={() => setOverviewLevel("history")}>Explore monthly reviews and personal bests <span aria-hidden="true">→</span></button>
            </>
          )}

          {overviewLevel === "measurement" && selectedMeasurement && (
            <>
              <button type="button" className="overview-back-button" onClick={() => setOverviewLevel("summary")}>← Growth overview</button>
              <header className="overview-detail-heading">
                <span className="progress-kicker">{selectedMeasurement.area}</span>
                <h2>{selectedMeasurement.name}</h2>
                <p>{selectedMeasurement.goal}</p>
              </header>
              {measurementError && <p className="progress-storage-error" role="alert">{measurementError}</p>}
              {(() => {
                const currentValue = getLatestMeasurementValue(selectedMeasurement);
                const latestPoint = getLatestMeasurementPoint(selectedMeasurement);
                return (
                  <article className="measurement-detail">
                    <div className="measurement-detail-summary">
                      <span className="progress-kicker">CHANGE SINCE START</span>
                      <strong>{measurementImprovement(selectedMeasurement, currentValue)}</strong>
                      <div><span>Starting · {formatMeasurementValue(selectedMeasurement.startingValue, selectedMeasurement.unit)}</span><span>Now · {formatMeasurementValue(currentValue, selectedMeasurement.unit)}</span></div>
                      <small>{formatDate(selectedMeasurement.startingDate)}{latestPoint ? ` — ${formatDate(latestPoint.date)}` : ""}</small>
                    </div>
                    <div className="measurement-toolbar"><span>Progress over time</span></div>
                    <MeasurementChart measurement={selectedMeasurement} period={measurementPeriod} onPeriodChange={setMeasurementPeriod} detail />
                    {selectedMeasurementFutureCount > 0 && <p className="measurement-chart-range-note" role="status">{selectedMeasurementFutureCount} future-dated {selectedMeasurementFutureCount === 1 ? "reading is" : "readings are"} excluded from the chart. Update or remove {selectedMeasurementFutureCount === 1 ? "it" : "them"} to keep the timeline accurate.</p>}
                    <details className="measurement-history-details" open>
                      <summary>{selectedMeasurement.points.length} {selectedMeasurement.points.length === 1 ? "reading" : "readings"} saved</summary>
                      <div className="measurement-history-content"><ol>
                        {selectedMeasurement.points.map((point, index) => ({ point, index })).sort((a, b) => new Date(b.point.date).getTime() - new Date(a.point.date).getTime() || b.index - a.index).map(({ point }) => (
                          <li key={point.id}>
                            <span>{formatMeasurementValue(point.value, selectedMeasurement.unit)}</span>
                            <time>{formatDate(point.date)}</time>
                            {!point.id.startsWith("measurement-baseline-") && <button type="button" onClick={() => deleteMeasurementPoint(selectedMeasurement, point)} aria-label={`Delete ${selectedMeasurement.name} reading from ${formatDate(point.date)}`}>Remove</button>}
                          </li>
                        ))}
                      </ol></div>
                    </details>
                    {measurementBestValue !== undefined && measurementBestValue !== selectedMeasurement.startingValue && (
                      <p className="measurement-best-note">Personal best · {formatMeasurementValue(measurementBestValue, selectedMeasurement.unit)}</p>
                    )}
                    <div className="measurement-detail-actions">
                      <button type="button" className="measurement-update-button" onClick={() => openMeasurementUpdate(selectedMeasurement)}>Add a new reading</button>
                      <button type="button" className="measurement-remove-button" onClick={() => deleteMeasurement(selectedMeasurement)}>Remove this measure</button>
                    </div>
                  </article>
                );
              })()}
              <section className="area-related-section">
                <h3>Connected to this goal</h3>
                {relatedEvidence.map((item) => (
                  <article className="overview-related-item" key={`${item.source}-${item.id}`}>
                    <span>{item.kind === "reflection" ? "Reflection" : item.kind === "memory" ? "Memory" : "Result"}</span>
                    <strong>{item.title}</strong>
                    <time>{formatDate(item.date)}</time>
                  </article>
                ))}
                {relatedMilestones.slice(0, 3).map((item, index) => (
                  <article className="overview-related-item" key={`${item.completedAt}-${index}`}>
                    <span>Milestone</span><strong>{item.title}</strong><time>{formatDate(item.completedAt)}</time>
                  </article>
                ))}
                {relatedEvidence.length === 0 && relatedMilestones.length === 0 && <p className="overview-soft-note">Goal-related moments will appear here as you save them.</p>}
              </section>
            </>
          )}

          {overviewLevel === "history" && (
            <>
              <button type="button" className="overview-back-button" onClick={() => setOverviewLevel("summary")}>← Growth overview</button>
              <header className="overview-detail-heading">
                <span className="progress-kicker">YOUR STORY SO FAR</span>
                <h2>Full history</h2>
                <p>{chapter} · {progressPercent}% of your LifeOS path</p>
              </header>
              {personalBests.length > 0 && (
                <section className="overview-history-section">
                  <h3>Personal bests</h3>
                  {personalBests.map(({ measurement, bestValue, currentPoint }) => (
                    <button type="button" className="overview-related-item overview-history-row" key={measurement.id} onClick={() => {
                      setSelectedArea(measurement.area);
                      setSelectedMeasurementId(measurement.id);
                      setOverviewLevel("measurement");
                    }}>
                      <span>{measurement.area}</span><strong>{measurement.name} · {formatMeasurementValue(bestValue, measurement.unit)}</strong><time>{currentPoint ? formatDate(currentPoint.date) : ""}</time>
                    </button>
                  ))}
                </section>
              )}
              <section className="overview-history-section">
                <div className="overview-section-heading">
                  <h3>Your month in review</h3>
                  <label className="month-review-picker">
                    <span className="sr-only">Choose a month to review</span>
                    <select value={reviewMonth} onChange={(event) => setReviewMonth(event.target.value)}>
                      {reviewMonthOptions.map((month) => <option key={month} value={month}>{formatMonth(month)}</option>)}
                    </select>
                  </label>
                </div>
                <p className="overview-soft-note">
                  {reviewMonthCompletions.length} {reviewMonthCompletions.length === 1 ? "milestone" : "milestones"}, {reviewMonthEntries.filter((entry) => entry.kind === "reflection").length} {reviewMonthEntries.filter((entry) => entry.kind === "reflection").length === 1 ? "reflection" : "reflections"}, {reviewMonthEntries.filter((entry) => entry.kind === "evidence").length} {reviewMonthEntries.filter((entry) => entry.kind === "evidence").length === 1 ? "result" : "results"}, and {reviewMonthReadings.length} {reviewMonthReadings.length === 1 ? "measurement reading" : "measurement readings"} in {formatMonth(reviewMonth)}.
                </p>
                {[...reviewMonthCompletions.map((item) => ({ title: item.title, date: item.completedAt, type: "Milestone" })),
                  ...reviewMonthEntries.map((item) => ({ title: item.title, date: item.date ?? item.createdAt, type: item.kind === "evidence" ? "Result" : "Reflection" })),
                  ...reviewMonthReadings.map(({ measurement, point }) => ({ title: `${measurement.name} · ${formatMeasurementValue(point.value, measurement.unit)}`, date: point.date, type: "Measurement" }))]
                  .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map((item, index) => (
                    <article className="overview-related-item" key={`${item.date}-${item.title}-${index}`}><span>{item.type}</span><strong>{item.title}</strong><time>{formatDate(item.date)}</time></article>
                  ))}
                {reviewMonthCompletions.length + reviewMonthEntries.length + reviewMonthReadings.length === 0 && <p className="overview-soft-note">Nothing was recorded during this month.</p>}
              </section>
              <section className="overview-history-section">
                <h3>Recent milestones</h3>
                {sortedHistory.slice(0, 8).map((item, index) => (
                  <article className="overview-related-item" key={`${item.completedAt}-${index}`}><span>{item.kind === "chapter" ? "Chapter" : "Quest"}</span><strong>{item.title}</strong><time>{formatDate(item.completedAt)}</time></article>
                ))}
                {sortedHistory.length === 0 && <p className="overview-soft-note">Your milestones will appear here as you progress.</p>}
              </section>
            </>
          )}
          {overviewLevel === "measurement" && !selectedMeasurement && (
            <div className="overview-empty-detail">
              <p>This measurement is no longer available.</p>
              <button type="button" onClick={() => setOverviewLevel("summary")}>Back to Growth overview</button>
            </div>
          )}
        </section>
      )}

      {view === "evidence" && (
        <section className="progress-section reflection-section" aria-label="Evidence">
          <div className="evidence-actions">
            <button type="button" className="reflection-primary-action" onClick={() => openNewEntry("reflection")}>Write a reflection</button>
            <button type="button" className="reflection-secondary-action" onClick={onAddMemory}>Save a memory</button>
            <button type="button" className="reflection-secondary-action" onClick={onAddResult}>Record an achievement</button>
          </div>
          {storageError && <p className="progress-storage-error" role="alert">{storageError}</p>}
          {notice && <p className="progress-save-notice" role="status">{notice}</p>}

          <section className="reflection-section" aria-labelledby="reflections-title">
            <div className="progress-card-heading"><h3 id="reflections-title">Reflections</h3></div>
            {sortedReflections.length ? sortedReflections.map((entry) => (
              <article className="reflection-entry-card" key={entry.id}>
                <div className="reflection-entry-meta"><span>REFLECTION</span><time>{formatDate(entry.date ?? entry.createdAt)}</time></div>
                <h3>{entry.title}</h3>
                {entry.prompt && <p className="reflection-entry-prompt">{entry.prompt}</p>}
                <p className="reflection-entry-body">{entry.body}</p>
                {entry.image && <img className="reflection-entry-image" src={entry.image} alt={`Memory for ${entry.title}`} />}
                {entry.category && <p className="reflection-entry-category">{entry.category}</p>}
                {entry.relatedQuest && <p className="reflection-connection">Connected to {entry.relatedQuest}</p>}
                <div className="reflection-entry-actions">
                  <button type="button" onClick={() => openEditEntry(entry)}>Edit</button>
                  <button type="button" onClick={() => deleteEntry(entry)}>Delete</button>
                </div>
              </article>
            )) : (
              <div className="reflection-empty-state"><h3>No reflections yet</h3><p>Save a reflection to return to what you learned.</p></div>
            )}
          </section>

          <section className="reflection-section" aria-labelledby="memories-title">
            <div className="progress-card-heading"><h3 id="memories-title">Memories</h3></div>
            {sortedMemories.length ? (
              <div className="records-gallery">
                {sortedMemories.map((record) => (
                  <article className="record-gallery-card" key={record.id}>
                    {record.image && <img src={record.image} alt={record.title} />}
                    <h2>{record.title}</h2>
                    {record.description && <p>{record.description}</p>}
                    <time>{formatDate(record.date || record.createdAt)}</time>
                    <div className="reflection-entry-actions">
                      <button type="button" onClick={() => onEditRecord?.(record.id)}>Edit</button>
                      <button type="button" onClick={() => onDeleteRecord?.(record.id)}>Delete</button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="reflection-empty-state"><h3>No memories saved yet</h3><p>Add an image or moment you want to keep.</p></div>
            )}
          </section>

          <section className="reflection-section" aria-labelledby="results-title">
            <div className="progress-card-heading"><h3 id="results-title">Achievements and results</h3></div>
            {sortedResults.length || sortedRecordResults.length ? (
              <>
                {sortedResults.map((entry) => (
                  <article className="reflection-entry-card" key={entry.id}>
                    <div className="reflection-entry-meta"><span>RESULT</span><time>{formatDate(entry.date ?? entry.createdAt)}</time></div>
                    <h3>{entry.title}</h3>
                    <p className="reflection-entry-body">{entry.body}</p>
                    {entry.image && <img className="reflection-entry-image" src={entry.image} alt={`Evidence for ${entry.title}`} />}
                    {entry.category && <p className="reflection-entry-category">{entry.category}</p>}
                    {entry.relatedQuest && <p className="reflection-connection">Connected to {entry.relatedQuest}</p>}
                    <div className="reflection-entry-actions">
                      <button type="button" onClick={() => openEditEntry(entry)}>Edit</button>
                      <button type="button" onClick={() => deleteEntry(entry)}>Delete</button>
                    </div>
                  </article>
                ))}
                {sortedRecordResults.map((record) => (
                  <article className="reflection-entry-card" key={record.id}>
                    <div className="reflection-entry-meta"><span>RESULT</span><time>{formatDate(record.date || record.createdAt)}</time></div>
                    <h3>{record.title}</h3>
                    <p className="reflection-entry-body">{record.description}</p>
                    {record.image && <img className="reflection-entry-image" src={record.image} alt={`Evidence for ${record.title}`} />}
                    {record.category && <p className="reflection-entry-category">{record.category}</p>}
                    {record.relatedGoal && <p className="reflection-connection">Connected to {record.relatedGoal}</p>}
                    <div className="reflection-entry-actions">
                      <button type="button" onClick={() => onEditRecord?.(record.id)}>Edit</button>
                      <button type="button" onClick={() => onDeleteRecord?.(record.id)}>Delete</button>
                    </div>
                  </article>
                ))}
              </>
            ) : (
              <div className="reflection-empty-state"><h3>No results recorded yet</h3><p>Record an achievement to keep a note of it.</p></div>
            )}
          </section>
        </section>
      )}

      {measurementFormOpen && (
        <div className="progress-form-overlay" role="presentation" onClick={() => setMeasurementFormOpen(false)}>
          <form className="progress-entry-form" role="dialog" aria-modal="true" aria-labelledby="measurement-form-title" onSubmit={saveMeasurement} onClick={(event) => event.stopPropagation()}>
            <div className="progress-form-top">
              <span className="progress-kicker">{editingMeasurementId ? "ADD TO YOUR HISTORY" : "ESTABLISH A BASELINE"}</span>
              <button type="button" aria-label="Close measurement form" onClick={() => setMeasurementFormOpen(false)}>×</button>
            </div>
            <h2 id="measurement-form-title">{editingMeasurementId ? `Update ${measurementName}` : "Record a measure"}</h2>
            {!editingMeasurementId && (
              <>
                <label><span>What are you measuring?</span><input value={measurementName} onChange={(event) => setMeasurementName(event.target.value)} maxLength={70} placeholder="Running distance, reading speed..." required /></label>
                <label><span>Development area</span><select value={measurementArea} onChange={(event) => setMeasurementArea(event.target.value as DevelopmentArea)}>{developmentAreas.map((area) => <option key={area} value={area}>{area}</option>)}</select></label>
                <label><span>Record type</span><select value={measurementMethod} onChange={(event) => setMeasurementMethod(event.target.value as typeof measurementMethod)}><option value="measured">Measured result</option><option value="self-assessed">Self-assessment</option></select></label>
                {measurementMethod === "measured" && <label><span>Unit</span><input value={measurementUnit} onChange={(event) => setMeasurementUnit(event.target.value)} maxLength={20} placeholder="km, reps, minutes..." required /></label>}
                <label><span>Improvement means</span><select value={measurementDirection} onChange={(event) => setMeasurementDirection(event.target.value as typeof measurementDirection)}><option value="higher">A higher value</option><option value="lower">A lower value</option></select></label>
                <label><span>Starting value</span><input type="number" step="any" value={measurementStartingValue} onChange={(event) => setMeasurementStartingValue(event.target.value)} required /></label>
                <label><span>Starting date</span><input type="date" value={measurementStartingDate} max={todayMeasurementDate} onChange={(event) => setMeasurementStartingDate(event.target.value)} required /></label>
              </>
            )}
            {editingMeasurementId && (
              <div className="measurement-baseline-note">
                <span>STARTING POINT · {formatMeasurementValue(Number(measurementStartingValue), measurementUnit)}</span>
                <small>The original baseline is preserved. New readings are added to its history.</small>
              </div>
            )}
            <label><span>{editingMeasurementId ? "New reading" : "Current value"}</span><input type="number" step="any" value={measurementCurrentValue} onChange={(event) => setMeasurementCurrentValue(event.target.value)} required /></label>
            <label><span>Date recorded</span><input type="date" value={measurementDate} max={todayMeasurementDate} onChange={(event) => setMeasurementDate(event.target.value)} required /></label>
            {measurementError && <p className="progress-storage-error" role="alert">{measurementError}</p>}
            <button className="reflection-primary-action progress-save-button" type="submit" disabled={!measurementCurrentValue || (!editingMeasurementId && !measurementName.trim()) || (measurementMethod === "measured" && !editingMeasurementId && !measurementUnit.trim()) || saving}>{saving ? "Saving..." : editingMeasurementId ? "Add reading" : "Save starting point"} </button>
          </form>
        </div>
      )}

      {formOpen && (
        <div className="progress-form-overlay" role="presentation" onClick={closeForm}>
          <form className="progress-entry-form" role="dialog" aria-modal="true" aria-labelledby="progress-entry-title" onSubmit={saveEntry} onClick={(event) => event.stopPropagation()}>
            <div className="progress-form-top">
              <span className="progress-kicker">{editingId ? "MAKE IT YOUR OWN" : "A MOMENT FOR YOU"}</span>
              <button type="button" aria-label="Close entry form" onClick={closeForm}>×</button>
            </div>
            <h2 id="progress-entry-title">{editingId ? "Edit your entry" : kind === "evidence" ? "Record evidence" : "Write a reflection"}</h2>
            <div className="progress-kind-switch" role="group" aria-label="Entry type">
              <button type="button" className={kind === "reflection" ? "active" : ""} onClick={() => setKind("reflection")}>Reflection</button>
              <button type="button" className={kind === "evidence" ? "active" : ""} onClick={() => setKind("evidence")}>Evidence</button>
            </div>
            <label><span>Give this moment a title</span><input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={90} placeholder={kind === "evidence" ? "A result or skill I demonstrated..." : "A moment worth remembering..."} required /></label>
            {kind === "reflection" && (
              <label>
                <span>Optional reflection prompt</span>
                <select value={prompt} onChange={(event) => setPrompt(event.target.value)}>
                  <option value="">Choose a prompt</option>
                  {reflectionPrompts.map((reflectionPrompt) => <option key={reflectionPrompt} value={reflectionPrompt}>{reflectionPrompt}</option>)}
                </select>
              </label>
            )}
            <label><span>{kind === "evidence" ? "What happened?" : "What would you like to remember?"}</span><textarea value={body} onChange={(event) => setBody(event.target.value)} rows={5} maxLength={3000} placeholder="Write in your own words. This is just for you." required /></label>
            <label><span>Date</span><input type="date" value={reflectionDate} onChange={(event) => setReflectionDate(event.target.value)} required /></label>
            <label>
              <span>Development area (optional)</span>
              <select value={reflectionCategory} onChange={(event) => setReflectionCategory(event.target.value as DevelopmentArea | "")}>
                <option value="">No area selected</option>
                {developmentAreas.map((area) => <option key={area} value={area}>{area}</option>)}
              </select>
            </label>
            <label>
              <span>Connect to your goal or a completed quest (optional)</span>
              <select value={relatedQuest} onChange={(event) => setRelatedQuest(event.target.value)}>
                <option value="">No connection</option>
                <option value={`Goal: ${goal}`}>Goal: {goal}</option>
                {completedQuestTitles.map((questTitle, index) => <option key={`${questTitle}-${index}`} value={`Quest: ${questTitle}`}>{questTitle}</option>)}
              </select>
            </label>
            <label className="reflection-attachment-field">
              <span>Image attachment (optional)</span>
              <input type="file" accept="image/*" onChange={handleReflectionImage} />
              {reflectionImage && <img src={reflectionImage} alt="Reflection attachment preview" />}
            </label>
            {storageError && <p className="progress-storage-error" role="alert">{storageError}</p>}
            <button className="reflection-primary-action progress-save-button" type="submit" disabled={!title.trim() || !body.trim() || saving}>{saving ? "Saving..." : editingId ? "Save changes" : "Save entry"}</button>
          </form>
        </div>
      )}
    </div>
  );
}

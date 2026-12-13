import type { GroupGranularity } from "@/stores/appStore";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return "";
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

const DATE_TIME_FMT_VI = new Intl.DateTimeFormat("vi-VN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const DATE_TIME_FMT_EN = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const MONTH_FMT_EN = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});

const FULL_DATE_FMT_EN = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function formatDateTime(unixSecs: number | null | undefined, lang: "vi" | "en"): string {
  if (!unixSecs) return "—";
  const d = new Date(unixSecs * 1000);
  return (lang === "vi" ? DATE_TIME_FMT_VI : DATE_TIME_FMT_EN).format(d);
}

const DATE_KEY_HOUR_CACHE = new Map<
  number,
  { y: string; ym: string; ymd: string }
>();

export function getDateGroupKey(unixSecs: number, granularity: GroupGranularity): string {
  const hourBucket = Math.floor(unixSecs / 3600);
  let entry = DATE_KEY_HOUR_CACHE.get(hourBucket);
  if (!entry) {
    if (DATE_KEY_HOUR_CACHE.size >= 4096) {
      DATE_KEY_HOUR_CACHE.clear();
    }
    const d = new Date(unixSecs * 1000);
    const y = String(d.getFullYear());
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    entry = { y, ym: `${y}-${m}`, ymd: `${y}-${m}-${day}` };
    DATE_KEY_HOUR_CACHE.set(hourBucket, entry);
  }
  if (granularity === "year") return entry.y;
  if (granularity === "month") return entry.ym;
  return entry.ymd;
}

const VI_WEEKDAYS = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];

export function formatGroupHeading(
  key: string,
  granularity: GroupGranularity,
  lang: "vi" | "en",
  count: number,
  refKeys?: { todayKey: string; yestKey: string },
): { title: string; shortLabel: string } {
  const unit = lang === "vi" ? "mục" : count === 1 ? "item" : "items";

  if (granularity === "year") {
    const title = lang === "vi" ? `Năm ${key} • ${count} ${unit}` : `${key} • ${count} ${unit}`;
    return { title, shortLabel: key };
  }

  if (granularity === "month") {
    const [y, m] = key.split("-").map(Number);
    const label =
      lang === "vi"
        ? `Tháng ${String(m).padStart(2, "0")}/${y}`
        : MONTH_FMT_EN.format(new Date(y, (m || 1) - 1, 1));
    const shortLabel = `${String(m).padStart(2, "0")}/${y}`;
    return { title: `${label} • ${count} ${unit}`, shortLabel };
  }

  const [y, m, day] = key.split("-").map(Number);
  let todayKey: string;
  let yestKey: string;
  if (refKeys) {
    todayKey = refKeys.todayKey;
    yestKey = refKeys.yestKey;
  } else {
    const now = new Date();
    todayKey = getDateGroupKey(Math.floor(now.getTime() / 1000), "day");
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    yestKey = getDateGroupKey(Math.floor(yesterday.getTime() / 1000), "day");
  }

  let datePart: string;
  if (key === todayKey) {
    datePart = lang === "vi" ? "Hôm nay" : "Today";
  } else if (key === yestKey) {
    datePart = lang === "vi" ? "Hôm qua" : "Yesterday";
  } else if (lang === "vi") {
    const d = new Date(y, (m || 1) - 1, day || 1);
    const wd = VI_WEEKDAYS[d.getDay()];
    datePart = `${wd}, ${String(day).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
  } else {
    datePart = FULL_DATE_FMT_EN.format(new Date(y, (m || 1) - 1, day || 1));
  }

  const shortLabel = `${String(m).padStart(2, "0")}/${y}`;
  return { title: `${datePart} • ${count} ${unit}`, shortLabel };
}

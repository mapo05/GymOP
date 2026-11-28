import { normalizeEquipmentName, weekendCategory, TIME_NAMES, type UploadRow } from "./story1";

export type AnalyticsOptions = {
  weekendView: "same" | "separate";
  weekCount: number;
  limits: Record<string, number>;
  today?: string;
};

export type Result = {
  equipmentName: string;
  timeOfDay: string;
  dayCategory: "same" | "weekday" | "weekend";
  weeksIncluded: number;
  weeksIncludedDates: string[];
  peoplePerHour: number;
  minutesPerPerson: number;
  points: number;
  limit: number;
  numberOwned: number;
  numberAvailable: number;
  status: "Backed up" | "Not backed up" | "Unavailable";
  rank: number | null;
  extraMachines: number | null;
  recommendation: string | null;
  isStale: boolean;
};

type DailySummary = {
  people: number;
  minutes: number;
  owned: number;
  available: number;
  days: Set<string>;
  latestDayIndex: number;
  latestOwned: number;
  latestAvailable: number;
};

const DAY_INDEX: Record<string, number> = {
  Monday: 0,
  Tuesday: 1,
  Wednesday: 2,
  Thursday: 3,
  Friday: 4,
  Saturday: 5,
  Sunday: 6,
};

function machineKey(name: string) {
  return normalizeEquipmentName(name).toLowerCase();
}

function dayCount(value: DailySummary) {
  return Math.max(value.days.size, 1);
}

function dateDifferenceDays(date: string, today: string) {
  const start = new Date(`${date}T00:00:00Z`).getTime();
  const now = new Date(`${today}T00:00:00Z`).getTime();
  return Math.floor((now - start) / 86400000);
}

function average(values: number[]) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
}

export function calculateResults(rows: UploadRow[], options: AnalyticsOptions): Result[] {
  // Exclude future-dated legacy records as a second safety layer. Upload
  // validation blocks these for new files, but analytics must not trust stored
  // records blindly after schema/validator changes.
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const allWeeks = [...new Set(rows
    .filter((row) => row.weekStartDate <= today)
    .map((row) => row.weekStartDate))]
    .sort((left, right) => right.localeCompare(left));
  if (!allWeeks.length) return [];
  const count = Math.max(1, Math.floor(options.weekCount));
  const latestWeek = allWeeks[0];
  const latestDate = new Date(`${latestWeek}T00:00:00Z`);
  const earliestDate = new Date(latestDate);
  earliestDate.setUTCDate(earliestDate.getUTCDate() - (count - 1) * 7);
  const earliestWeek = earliestDate.toISOString().slice(0, 10);
  // Use a calendar window rather than simply the N latest uploads. This prevents
  // old, widely separated uploads from being presented as consecutive weeks.
  const weeks = allWeeks.filter((week) => week >= earliestWeek && week <= latestWeek);

  const selectedRows = rows.filter((row) => weeks.includes(row.weekStartDate));
  const weekly = new Map<string, Map<string, Map<string, DailySummary>>>();
  const machineNames = new Map<string, string>();
  const timeNames = new Map<string, string>();

  for (const row of selectedRows) {
    const equipment = machineKey(row.equipmentName);
    const time = row.timeOfDay.toLowerCase();
    const week = row.weekStartDate;
    const key = `${equipment}|${time}`;
    machineNames.set(equipment, normalizeEquipmentName(row.equipmentName));
    timeNames.set(time, row.timeOfDay);

    if (!weekly.has(week)) weekly.set(week, new Map());
    const weekData = weekly.get(week)!;
    if (!weekData.has(key)) weekData.set(key, new Map());
    const buckets = weekData.get(key)!;
    // Closed periods are explicitly marked and must not count as zero-demand days.
    if (row.closed) continue;
    // Recalculate from the day label so legacy uploads stored with the old
    // Friday/weekend classification are interpreted consistently.
    const category = weekendCategory(row.dayType);
    if (!buckets.has(category)) {
      buckets.set(category, {
        people: 0,
        minutes: 0,
        owned: 0,
        available: 0,
        days: new Set(),
        latestDayIndex: -1,
        latestOwned: row.numberOwned,
        latestAvailable: row.numberAvailable ?? row.numberOwned,
      });
    }
    const summary = buckets.get(category)!;
    summary.people += row.totalPeople;
    summary.minutes += row.totalMinutes;
    summary.owned += row.numberOwned;
    summary.available += row.numberAvailable ?? row.numberOwned;
    summary.days.add(row.dayType);
    const dayIndex = DAY_INDEX[row.dayType] ?? -1;
    if (dayIndex >= summary.latestDayIndex) {
      summary.latestDayIndex = dayIndex;
      summary.latestOwned = row.numberOwned;
      summary.latestAvailable = row.numberAvailable ?? row.numberOwned;
    }
  }

  const keys = new Set<string>();
  for (const weekData of weekly.values()) {
    for (const key of weekData.keys()) keys.add(key);
  }

  const rawResults: Omit<Result, "rank">[] = [];
  for (const key of keys) {
    const [equipmentKey, timeKey] = key.split("|");
    const categories: Array<"same" | "weekday" | "weekend"> =
      options.weekendView === "separate" ? ["weekday", "weekend"] : ["same"];

    for (const category of categories) {
      const weeklyPeople: number[] = [];
      const weeklyMinutes: number[] = [];
      const weeklyOwned: number[] = [];
      const weeklyAvailable: number[] = [];
      const weekDates: string[] = [];

      for (const week of weeks) {
        const buckets = weekly.get(week)?.get(key);
        const weekday = buckets?.get("weekday");
        const weekend = buckets?.get("weekend");
        let chosen: { people: number; minutes: number; owned: number; available: number } | null;
        if (category === "same") {
          chosen = combineCategories(weekday, weekend);
        } else {
          const daily = category === "weekday" ? weekday : weekend;
          chosen = daily
            ? {
                people: daily.people / dayCount(daily),
                minutes: daily.minutes / dayCount(daily),
                owned: daily.owned / dayCount(daily),
                available: daily.available / dayCount(daily),
              }
            : null;
        }
        if (!chosen) continue;

        weeklyPeople.push(chosen.people);
        weeklyMinutes.push(chosen.minutes);
        const latestInventory = category === "same"
          ? [weekday, weekend].filter((summary): summary is DailySummary => summary !== undefined)
              .reduce<DailySummary | undefined>((latest, summary) =>
                !latest || summary.latestDayIndex > latest.latestDayIndex ? summary : latest, undefined)
          : category === "weekday" ? weekday : weekend;
        weeklyOwned.push(latestInventory?.latestOwned ?? chosen.owned);
        weeklyAvailable.push(latestInventory?.latestAvailable ?? chosen.available);
        weekDates.push(week);
      }

      if (!weekDates.length) continue;
      const people = average(weeklyPeople);
      const minutes = average(weeklyMinutes);
      // Demand is averaged over the selected period. Owned and operational
      // inventory use the latest week with data for this result group.
      const owned = weeklyOwned[0] ?? average(weeklyOwned);
      const available = weeklyAvailable[0] ?? average(weeklyAvailable);
      const minutesPerPerson = people > 0 ? minutes / people : 0;
      const hours = hoursFor(timeNames.get(timeKey) ?? "");
      const peoplePerHour = people / hours;
      const unavailable = available <= 0;
      const points = unavailable ? 0 : (minutesPerPerson / 5) * peoplePerHour / available;
      const configuredLimit = Object.entries(options.limits).find(([name]) => machineKey(name) === equipmentKey)?.[1];
      const limit = configuredLimit ?? 12;
      const backedUp = !unavailable && points > limit;
      const extraMachines = backedUp
        ? Math.max(0, Math.ceil(((minutesPerPerson / 5) * peoplePerHour) / limit) - Math.floor(available))
        : null;
      const formattedCategory =
        category === "same" ? "" : ` (${category === "weekday" ? "Weekday" : "Weekend"})`;

      rawResults.push({
        equipmentName: machineNames.get(equipmentKey) ?? equipmentKey,
        timeOfDay: timeNames.get(timeKey) ?? timeKey,
        dayCategory: category,
        weeksIncluded: weekDates.length,
        weeksIncludedDates: [...weekDates],
        peoplePerHour,
        minutesPerPerson,
        points,
        limit,
        numberOwned: owned,
        numberAvailable: available,
        status: unavailable ? "Unavailable" : backedUp ? "Backed up" : "Not backed up",
        extraMachines,
        recommendation: backedUp
          ? `Review whether additional capacity or equipment availability needs adjustment for ${machineNames.get(equipmentKey) ?? equipmentKey} during ${timeNames.get(timeKey) ?? timeKey}${formattedCategory}.`
          : null,
        isStale: dateDifferenceDays(
          weekDates[0] ?? weekDates.at(-1) ?? latestWeek,
          today,
        ) > 14,
      });
    }
  }

  rawResults.sort((a, b) => {
    const timeDifference =
      TIME_NAMES.indexOf(a.timeOfDay as (typeof TIME_NAMES)[number]) -
      TIME_NAMES.indexOf(b.timeOfDay as (typeof TIME_NAMES)[number]);
    if (timeDifference !== 0) return timeDifference;
    if (a.dayCategory !== b.dayCategory) {
      return a.dayCategory === "weekday" ? -1 : b.dayCategory === "weekday" ? 1 : 0;
    }
    const aUnavailable = a.status === "Unavailable";
    const bUnavailable = b.status === "Unavailable";
    if (aUnavailable && bUnavailable) return 0;
    if (aUnavailable) return 1;
    if (bUnavailable) return -1;
    return b.points - a.points;
  });

  const ranks = new Map<string, number>();
  return rawResults.map((result) => {
    const group = `${result.timeOfDay}|${result.dayCategory}`;
    if (result.status === "Unavailable") return { ...result, rank: null };
    const rank = (ranks.get(group) ?? 0) + 1;
    ranks.set(group, rank);
    return { ...result, rank };
  });
}

function combineCategories(
  weekday?: DailySummary,
  weekend?: DailySummary,
): { people: number; minutes: number; owned: number; available: number } | null {
  const averages: Array<{ people: number; minutes: number; owned: number; available: number; weight: number }> = [];
  if (weekday) {
    const days = dayCount(weekday);
    averages.push({
      people: weekday.people / days,
      minutes: weekday.minutes / days,
      owned: weekday.owned / days,
      available: weekday.available / days,
      weight: 5,
    });
  }
  if (weekend) {
    const days = dayCount(weekend);
    averages.push({
      people: weekend.people / days,
      minutes: weekend.minutes / days,
      owned: weekend.owned / days,
      available: weekend.available / days,
      weight: 2,
    });
  }
  if (!averages.length) return null;

  const totalWeight = averages.reduce((total, item) => total + item.weight, 0);
  return {
    people: averages.reduce((total, item) => total + item.people * item.weight, 0) / totalWeight,
    minutes: averages.reduce((total, item) => total + item.minutes * item.weight, 0) / totalWeight,
    owned: averages.reduce((total, item) => total + item.owned * item.weight, 0) / totalWeight,
    available: averages.reduce((total, item) => total + item.available * item.weight, 0) / totalWeight,
  };
}

function hoursFor(time: string) {
  return time === "Mid-day" ? 4 : 3;
}

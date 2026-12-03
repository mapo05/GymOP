import { describe, expect, it } from "vitest";
import {
  applyBrokenMachineCounts,
  buildPastMonthReport,
  calculateResults,
  gradePoints,
  type AnalyticsOptions,
} from "../lib/analytics";
import type { UploadRow } from "../lib/story1";

function row(
  equipmentName: string,
  dayType: string,
  timeOfDay: string,
  totalPeople: number,
  totalMinutes: number,
  numberOwned = 1,
  weekStartDate = "2026-11-16",
): UploadRow {
  return {
    weekStartDate,
    equipmentName,
    numberOwned,
    timeOfDay,
    dayType,
    dayCategory: ["Saturday", "Sunday"].includes(dayType) ? "weekend" : "weekday",
    totalPeople,
    totalMinutes,
  };
}

const base: AnalyticsOptions = {
  weekendView: "same",
  weekCount: 1,
  limits: {},
  today: "2026-11-18",
};

describe("utilization grades", () => {
  it("uses the configured limit as the grade scale and includes the 15 percent Empty cutoff", () => {
    expect(gradePoints(1.8, 12)).toBe("E");
    expect(gradePoints(1.81, 12)).toBe("C");
    expect(gradePoints(6, 12)).toBe("B");
    expect(gradePoints(9, 12)).toBe("A");
    expect(gradePoints(12, 12)).toBe("A");
    expect(gradePoints(12.01, 12)).toBe("F");
    expect(gradePoints(1, 0)).toBeNull();
  });

  it("builds a past-month trend using available weekly points and excludes unavailable machines", () => {
    const weeks = ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16"];
    const weeklyResults = {
      "2026-10-26": calculateResults([
        row("Treadmill", "Monday", "Early morning", 1, 15, 1, "2026-10-26"),
      ], base),
      "2026-11-02": calculateResults([
        row("Treadmill", "Monday", "Early morning", 1, 30, 1, "2026-11-02"),
      ], base),
      "2026-11-09": [],
      "2026-11-16": [],
    };

    const report = buildPastMonthReport(weeks, weeklyResults, { treadmill: 0 });
    expect(report.machines[0]).toMatchObject({
      equipmentName: "Treadmill",
      grade: "E",
      recommendation: "Empty",
      weeksIncluded: 2,
    });
    expect(report.machines[0].series[0]).toMatchObject({
      timeOfDay: "Early morning",
      points: [1, 2, null, null],
      averagePoints: 1.5,
      grade: "E",
    });

    const unavailableResults = calculateResults([
      { ...row("Bike", "Monday", "Early morning", 0, 0, 1), numberAvailable: 0 },
    ], base);
    const unavailableReport = buildPastMonthReport(
      weeks,
      { ...weeklyResults, "2026-11-16": unavailableResults },
      {},
    );
    expect(unavailableReport.machines.some((machine) => machine.equipmentName === "Bike")).toBe(false);
  });

  it("adds the broken-equipment flag only to F-grade monthly recommendations", () => {
    const weeks = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"];
    const weeklyResults = {
      "2026-11-16": calculateResults([
        row("Squat Rack", "Monday", "Early morning", 91, 1820, 2, "2026-11-16"),
      ], { ...base, today: "2026-12-08" }),
      "2026-11-23": [],
      "2026-11-30": [],
      "2026-12-07": [],
    };
    const report = buildPastMonthReport(weeks, weeklyResults, { "squat rack": 1 });
    expect(report.machines[0]).toMatchObject({
      grade: "F",
      recommendation: "Increase Capacity",
      brokenCount: 1,
      redFlag: true,
    });
  });
});

describe("congestion scores and recommendations", () => {
  it("uses broken-machine settings to reduce only the latest week's scored availability", () => {
    const rows = [
      { ...row("Treadmill", "Monday", "Early morning", 90, 1800, 4, "2026-11-09"), numberAvailable: 4 },
      { ...row("Treadmill", "Monday", "Early morning", 90, 1800, 4, "2026-11-16"), numberAvailable: 4 },
    ];

    const adjusted = applyBrokenMachineCounts(rows, { treadmill: 1 });
    expect(adjusted.map((item) => item.numberAvailable)).toEqual([4, 3]);

    const result = calculateResults(adjusted, { ...base, weekCount: 2 })[0];
    expect(result).toMatchObject({ numberOwned: 4, numberAvailable: 3, points: 40 });
  });

  it("uses the time band hours and treats exactly the limit as not backed up", () => {
    const results = calculateResults([
      row("Treadmill", "Monday", "Early morning", 90, 1800, 10),
    ], base);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      peoplePerHour: 30,
      minutesPerPerson: 20,
      points: 12,
      status: "Not backed up",
    });
  });

  it("uses unrounded points for the backed-up decision and rounds extra capacity up", () => {
    const result = calculateResults([
      row("Treadmill", "Monday", "Early morning", 91, 1820, 10),
    ], base)[0];
    expect(result.points).toBeCloseTo(12.133333);
    expect(result.status).toBe("Backed up");
    expect(result.extraMachines).toBe(1);
  });

  it("ranks machine types and recommends only those above their limit", () => {
    const results = calculateResults([
      row("Treadmill", "Monday", "Early morning", 90, 1800, 10),
      row("Squat Rack", "Monday", "Early morning", 30, 900, 2),
      row("Cable Machine", "Tuesday", "Morning", 24, 240, 4),
      row("Bench", "Wednesday", "Mid-day", 48, 480, 1),
      row("Leg Press", "Thursday", "Evening", 36, 720, 2),
      row("Rowing Machine", "Friday", "Mid-day", 0, 0, 3),
    ], base);

    expect(results.filter((result) => result.recommendation)).toHaveLength(3);
    expect(results.find((result) => result.equipmentName === "Squat Rack")).toMatchObject({
      points: 30,
      extraMachines: 3,
      recommendation: "Review whether additional capacity or equipment availability needs adjustment for Squat Rack during Early morning.",
    });
    expect(results.find((result) => result.equipmentName === "Bench")?.extraMachines).toBe(1);
    expect(results.find((result) => result.equipmentName === "Leg Press")?.extraMachines).toBe(2);
    expect(results.filter((result) => result.timeOfDay === "Early morning").map((item) => item.equipmentName))
      .toEqual(["Squat Rack", "Treadmill"]);
  });

  it("averages each day group, then combines five weekdays and two weekend days", () => {
    const dailyRows = [
      ...["Monday", "Tuesday", "Wednesday", "Thursday"].map((day) =>
        row("Treadmill", day, "Early morning", 90, 1800, 10),
      ),
      ...["Friday", "Saturday", "Sunday"].map((day) =>
        row("Treadmill", day, "Early morning", 60, 1200, 10),
      ),
    ];
    const result = calculateResults(dailyRows, base)[0];

    expect(result.peoplePerHour).toBeCloseTo((84 * 5 + 60 * 2) / 7 / 3);
    expect(result.minutesPerPerson).toBe(20);
    expect(result.points).toBeCloseTo(10.285714);
  });

  it("shows weekday and weekend results separately when requested", () => {
    const results = calculateResults([
      row("Treadmill", "Monday", "Early morning", 90, 1800, 10),
      row("Treadmill", "Friday", "Early morning", 90, 1800, 10),
      row("Treadmill", "Saturday", "Early morning", 60, 1200, 10),
    ], { ...base, weekendView: "separate" });

    expect(results.map((result) => [result.dayCategory, result.peoplePerHour, result.points])).toEqual([
      ["weekday", 30, 12],
      ["weekend", 20, 8],
    ]);
  });

  it("averages weekly totals before scoring over the selected number of weeks", () => {
    const results = calculateResults([
      row("Treadmill", "Monday", "Early morning", 90, 1800, 10, "2026-11-09"),
      row("Treadmill", "Monday", "Early morning", 110, 2200, 10, "2026-11-16"),
    ], { ...base, weekCount: 2 });

    expect(results[0].peoplePerHour).toBeCloseTo(100 / 3);
    expect(results[0].minutesPerPerson).toBe(20);
    expect(results[0].points).toBeCloseTo(13.333333);
    expect(results[0].extraMachines).toBe(2);
  });

  it("applies a gym-specific machine limit immediately", () => {
    const results = calculateResults([
      row("Cable Machine", "Monday", "Morning", 24, 240, 4),
    ], { ...base, limits: { "cable machine": 3 } });

    expect(results[0]).toMatchObject({ points: 4, limit: 3, status: "Backed up" });
  });

  it("returns no extra-machine recommendations when everything is within limit", () => {
    const results = calculateResults([
      row("Treadmill", "Monday", "Early morning", 90, 1800, 10),
    ], base);
    expect(results[0].recommendation).toBeNull();
    expect(results[0].extraMachines).toBeNull();
  });

  it("ignores future-dated stored rows even if they bypass upload validation", () => {
    const results = calculateResults([
      row("Bike", "Monday", "Early morning", 20, 160, 1, "2026-11-16"),
      row("Bike", "Monday", "Early morning", 120, 960, 1, "2026-12-07"),
    ], { ...base, weekCount: 4, today: "2026-11-28" });
    expect(results).toHaveLength(1);
    expect(results[0].weeksIncludedDates).toEqual(["2026-11-16"]);
    expect(results[0].peoplePerHour).toBeCloseTo(20 / 3);
  });

  it("marks data older than two weeks as stale", () => {
    const result = calculateResults([
      row("Treadmill", "Monday", "Early morning", 90, 1800, 10, "2026-11-02"),
    ], { ...base, today: "2026-11-18" });
    expect(result[0].isStale).toBe(true);
  });

  it("does not treat uploads outside the selected calendar window as consecutive weeks", () => {
    const results = calculateResults([
      row("Treadmill", "Monday", "Early morning", 60, 1200, 10, "2026-10-05"),
      row("Treadmill", "Monday", "Early morning", 100, 2000, 8, "2026-11-16"),
    ], { ...base, weekCount: 4 });
    expect(results).toHaveLength(1);
    expect(results[0].weeksIncluded).toBe(1);
    expect(results[0].weeksIncludedDates).toEqual(["2026-11-16"]);
    expect(results[0].peoplePerHour).toBeCloseTo(100 / 3);
    expect(results[0].numberOwned).toBe(8);
  });

  it("marks an older machine stale independently of another machine's recent upload", () => {
    const results = calculateResults([
      row("Rack", "Monday", "Early morning", 20, 160, 1, "2026-10-26"),
      row("Bike", "Monday", "Early morning", 20, 80, 1, "2026-11-16"),
    ], { ...base, weekCount: 4, today: "2026-11-28" });
    expect(results.find((item) => item.equipmentName === "Rack")?.isStale).toBe(true);
    expect(results.find((item) => item.equipmentName === "Bike")?.isStale).toBe(false);
    expect(results.find((item) => item.equipmentName === "Rack")?.weeksIncludedDates).toEqual(["2026-10-26"]);
  });

  it("uses the latest observed inventory while averaging demand", () => {
    const result = calculateResults([
      row("Treadmill", "Monday", "Early morning", 90, 1800, 12, "2026-11-09"),
      row("Treadmill", "Monday", "Early morning", 110, 2200, 8, "2026-11-16"),
    ], { ...base, weekCount: 2 })[0];
    expect(result.peoplePerHour).toBeCloseTo(100 / 3);
    expect(result.numberOwned).toBe(8);
  });

  it("groups common plural aliases into one equipment type", () => {
    const results = calculateResults([
      row("Treadmill", "Monday", "Early morning", 20, 120, 2),
      row("Treadmills", "Tuesday", "Early morning", 20, 120, 2),
    ], base);
    expect(results).toHaveLength(1);
    expect(results[0].equipmentName).toBe("Treadmill");
  });

  it("normalizes an older Friday record even if it was saved as weekend", () => {
    const legacyFriday = {
      ...row("Treadmill", "Friday", "Early morning", 90, 1800, 10),
      dayCategory: "weekend" as const,
    };
    const results = calculateResults([legacyFriday], { ...base, weekendView: "separate" });
    expect(results).toHaveLength(1);
    expect(results[0].dayCategory).toBe("weekday");
  });

  it("excludes explicitly closed periods from the utilization average", () => {
    const results = calculateResults([
      row("Bike", "Monday", "Early morning", 90, 1800, 10),
      { ...row("Bike", "Tuesday", "Early morning", 0, 0, 10), closed: true },
    ], base);
    expect(results).toHaveLength(1);
    expect(results[0].peoplePerHour).toBe(30);
    expect(results[0].minutesPerPerson).toBe(20);
    expect(results[0].points).toBe(12);
  });

  it("uses the latest daily operational count, not an average of broken equipment", () => {
    const results = calculateResults([
      { ...row("Cable Machine", "Monday", "Morning", 20, 200, 2), numberAvailable: 1 },
      { ...row("Cable Machine", "Tuesday", "Morning", 20, 200, 2), numberAvailable: 2 },
    ], base);
    expect(results[0].numberOwned).toBe(2);
    expect(results[0].numberAvailable).toBe(2);
    expect(results[0].points).toBeCloseTo(6.666667);
    expect(results[0].status).toBe("Not backed up");
  });

  it("does not score or recommend capacity when no units are available", () => {
    const results = calculateResults([
      { ...row("Bench", "Monday", "Morning", 20, 200, 2), numberAvailable: 2 },
      { ...row("Bench", "Tuesday", "Morning", 0, 0, 2), numberAvailable: 0 },
    ], base);
    expect(results[0].status).toBe("Unavailable");
    expect(results[0].points).toBe(0);
    expect(results[0].rank).toBeNull();
    expect(results[0].recommendation).toBeNull();
  });

});

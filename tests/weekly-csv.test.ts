import { describe, expect, it } from "vitest";
import { parseUploadedData } from "../lib/story1";
import { createWeeklyCsv, type WeeklyCsvInput } from "../lib/weekly-csv";

function currentMonday() {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

describe("weekly CSV builder", () => {
  it("creates a CSV accepted by the weekly upload parser and leaves unrecorded periods blank", async () => {
    const input: WeeklyCsvInput = {
      weekStartDate: currentMonday(),
      machines: [{
        equipmentName: "Treadmill",
        numberOwned: "4",
        observations: {
          "Monday|Early morning": { people: "2", minutes: "10" },
          "Tuesday|Morning": { people: "0", minutes: "0" },
        },
      }],
    };

    const generated = createWeeklyCsv(input);
    const parsed = await parseUploadedData(generated.csv, "gymop-week.csv", "Gym A");

    expect(generated.rowCount).toBe(2);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows.map((row) => row.numberAvailable)).toEqual([4, 4]);
    expect(parsed.warnings[0]).toContain("33 of 35 expected");
  });

  it("rejects partial people/minutes observations before creating a file", () => {
    expect(() => createWeeklyCsv({
      weekStartDate: "2026-11-16",
      machines: [{
        equipmentName: "Treadmill",
        numberOwned: "4",
        observations: {
          "Monday|Early morning": { people: "2", minutes: "" },
        },
      }],
    }, "2026-11-20")).toThrow("Enter both people and total minutes");
  });

  it("rejects a week that does not start on Monday", () => {
    expect(() => createWeeklyCsv({
      weekStartDate: "2026-11-17",
      machines: [{
        equipmentName: "Treadmill",
        numberOwned: "4",
        observations: {},
      }],
    }, "2026-11-20")).toThrow("must be a Monday");
  });
});

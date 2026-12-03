export const WEEKLY_BUILDER_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const WEEKLY_BUILDER_TIME_PERIODS = [
  "Early morning",
  "Morning",
  "Mid-day",
  "Evening",
  "Late-night",
] as const;

export type WeeklyObservationDraft = { people: string; minutes: string };
export type WeeklyMachineDraft = {
  equipmentName: string;
  numberOwned: string;
  observations: Record<string, WeeklyObservationDraft>;
};

export type WeeklyCsvInput = {
  weekStartDate: string;
  machines: WeeklyMachineDraft[];
};

function observationKey(day: string, time: string) {
  return `${day}|${time}`;
}

function csvCell(value: string | number) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function machineKey(name: string) {
  const cleaned = name.trim().replace(/\s+/g, " ").toLowerCase();
  const aliases: Record<string, string> = {
    treadmill: "treadmill",
    treadmills: "treadmill",
    bike: "bike",
    bikes: "bike",
    bench: "bench",
    benches: "bench",
    "squat rack": "squat rack",
    "squat racks": "squat rack",
    "cable machine": "cable machine",
    "cable machines": "cable machine",
    "rowing machine": "rowing machine",
    "rowing machines": "rowing machine",
    "leg press": "leg press",
    "leg presses": "leg press",
  };
  return aliases[cleaned] ?? cleaned;
}

export function createWeeklyCsv(input: WeeklyCsvInput, today = new Date().toISOString().slice(0, 10)) {
  const { weekStartDate, machines } = input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate)) {
    throw new Error("Choose the Monday that starts this reporting week.");
  }
  const weekDate = new Date(`${weekStartDate}T00:00:00Z`);
  if (Number.isNaN(weekDate.getTime()) || weekDate.toISOString().slice(0, 10) !== weekStartDate) {
    throw new Error("Enter a valid week-start date.");
  }
  if (weekDate.getUTCDay() !== 1) {
    throw new Error("The week-start date must be a Monday.");
  }
  if (weekStartDate > today) {
    throw new Error("The week-start date cannot be in the future.");
  }
  if (machines.length === 0) {
    throw new Error("Add at least one machine.");
  }

  const headers = [
    "week start date",
    "equipment name",
    "number owned",
    "time of day",
    "day type",
    "total people",
    "total minutes",
  ];
  const seenMachines = new Set<string>();
  const rows: (string | number)[][] = [headers];

  for (const [machineIndex, machine] of machines.entries()) {
    const equipmentName = machine.equipmentName.trim().replace(/\s+/g, " ");
    if (!equipmentName) {
      throw new Error(`Enter a name for machine ${machineIndex + 1}.`);
    }
    if (/^[=+\-@]/.test(equipmentName) && !/^[+-]?\d+(\.\d+)?$/.test(equipmentName)) {
      throw new Error(`The name for machine ${machineIndex + 1} cannot start with =, +, - or @.`);
    }
    const key = machineKey(equipmentName);
    if (seenMachines.has(key)) {
      throw new Error(`"${equipmentName}" is listed more than once. Keep one entry for each machine type.`);
    }
    seenMachines.add(key);

    const numberOwned = Number(machine.numberOwned);
    if (!Number.isSafeInteger(numberOwned) || numberOwned < 1) {
      throw new Error(`Enter a whole number above 0 for the number of ${equipmentName} machines owned.`);
    }

    let machineRows = 0;
    for (const day of WEEKLY_BUILDER_DAYS) {
      for (const time of WEEKLY_BUILDER_TIME_PERIODS) {
        const observation = machine.observations[observationKey(day, time)] ?? { people: "", minutes: "" };
        const peopleText = observation.people.trim();
        const minutesText = observation.minutes.trim();
        if (!peopleText && !minutesText) continue;
        if (!peopleText || !minutesText) {
          throw new Error(`Enter both people and total minutes for ${equipmentName} on ${day}, ${time}, or leave both blank.`);
        }

        const people = Number(peopleText);
        const minutes = Number(minutesText);
        if (!Number.isSafeInteger(people) || people < 0) {
          throw new Error(`Enter a whole number of 0 or more people for ${equipmentName} on ${day}, ${time}.`);
        }
        if (!Number.isSafeInteger(minutes) || minutes < 0) {
          throw new Error(`Enter a whole number of 0 or more total minutes for ${equipmentName} on ${day}, ${time}.`);
        }
        if ((people === 0 && minutes > 0) || (people > 0 && minutes === 0)) {
          throw new Error(`People and total minutes must both be 0 or both be above 0 for ${equipmentName} on ${day}, ${time}.`);
        }

        rows.push([weekStartDate, equipmentName, numberOwned, time, day, people, minutes]);
        machineRows += 1;
      }
    }

    if (machineRows === 0) {
      throw new Error(`Enter at least one observation for ${equipmentName}, or remove that machine.`);
    }
  }

  if (rows.length === 1) {
    throw new Error("Enter at least one observation before downloading the spreadsheet.");
  }
  if (rows.length - 1 > 5000) {
    throw new Error("The spreadsheet would contain more than 5,000 rows. Download smaller weekly files.");
  }

  return {
    csv: `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`,
    rowCount: rows.length - 1,
  };
}

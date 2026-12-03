"use client";

import { useState, type FormEvent } from "react";
import {
  createWeeklyCsv,
  WEEKLY_BUILDER_DAYS as DAYS,
  WEEKLY_BUILDER_TIME_PERIODS as TIME_PERIODS,
  type WeeklyMachineDraft,
  type WeeklyObservationDraft,
} from "@/lib/weekly-csv";

function newMachineDraft(): WeeklyMachineDraft {
  return { equipmentName: "", numberOwned: "1", observations: {} };
}

function observationKey(day: string, time: string) {
  return `${day}|${time}`;
}

export default function WeeklyDataBuilder() {
  const [isOpen, setIsOpen] = useState(false);
  const [weekStartDate, setWeekStartDate] = useState("");
  const [machines, setMachines] = useState<WeeklyMachineDraft[]>([newMachineDraft()]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function updateMachine(index: number, updates: Partial<Pick<WeeklyMachineDraft, "equipmentName" | "numberOwned">>) {
    setMachines((current) =>
      current.map((machine, machineIndex) =>
        machineIndex === index ? { ...machine, ...updates } : machine,
      ),
    );
  }

  function updateObservation(index: number, day: string, time: string, field: keyof WeeklyObservationDraft, value: string) {
    const key = observationKey(day, time);
    setMachines((current) =>
      current.map((machine, machineIndex) => {
        if (machineIndex !== index) return machine;
        const observation = machine.observations[key] ?? { people: "", minutes: "" };
        return {
          ...machine,
          observations: {
            ...machine.observations,
            [key]: { ...observation, [field]: value },
          },
        };
      }),
    );
  }

  function downloadSpreadsheet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    let spreadsheet: ReturnType<typeof createWeeklyCsv>;
    try {
      spreadsheet = createWeeklyCsv({ weekStartDate, machines });
    } catch (creationError) {
      setError(creationError instanceof Error ? creationError.message : "The spreadsheet could not be created.");
      return;
    }

    const blob = new Blob([spreadsheet.csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `gymop-week-${weekStartDate}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage(`Downloaded ${spreadsheet.rowCount} data rows. Upload this CSV above to view results.`);
  }

  return (
    <>
      <button
        className="secondary data-builder-toggle"
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        {isOpen ? "Close spreadsheet builder" : "Create spreadsheet from my data"}
      </button>
      {isOpen && (
        <section className="data-builder" aria-labelledby="data-builder-title">
          <h3 id="data-builder-title">Create a weekly spreadsheet</h3>
          <p>
            Choose the Monday that starts the week, add each machine, and enter the people and total minutes for each
            day and time. Leave both boxes blank if you did not record that period. Enter 0 in both boxes when you
            recorded no use. Total minutes means everyone&apos;s machine-use minutes added together. The file assumes
            all owned machines are available; after uploading, set any broken machines in Results and Recommendations.
          </p>
          <form className="stack" onSubmit={downloadSpreadsheet}>
            <div className="builder-week-start">
              <label htmlFor="builder-week-start">Week starts on Monday</label>
              <input
                id="builder-week-start"
                type="date"
                required
                value={weekStartDate}
                onChange={(event) => setWeekStartDate(event.target.value)}
              />
            </div>
            {machines.map((machine, machineIndex) => (
              <section className="builder-machine" key={machineIndex}>
                <div className="builder-machine-heading">
                  <h4>Machine {machineIndex + 1}</h4>
                  {machines.length > 1 && (
                    <button
                      className="secondary"
                      type="button"
                      onClick={() => setMachines((current) => current.filter((_, index) => index !== machineIndex))}
                    >
                      Remove machine
                    </button>
                  )}
                </div>
                <div className="builder-machine-fields">
                  <div>
                    <label htmlFor={`builder-machine-name-${machineIndex}`}>Machine name</label>
                    <input
                      id={`builder-machine-name-${machineIndex}`}
                      type="text"
                      required
                      value={machine.equipmentName}
                      placeholder="For example, Treadmill"
                      onChange={(event) => updateMachine(machineIndex, { equipmentName: event.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor={`builder-machine-owned-${machineIndex}`}>Number owned</label>
                    <input
                      id={`builder-machine-owned-${machineIndex}`}
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={machine.numberOwned}
                      onChange={(event) => updateMachine(machineIndex, { numberOwned: event.target.value })}
                    />
                  </div>
                </div>
                <div className="builder-table-wrap">
                  <table className="builder-table">
                    <thead>
                      <tr>
                        <th rowSpan={2} scope="col">Day</th>
                        {TIME_PERIODS.map((time) => (
                          <th key={time} colSpan={2} scope="colgroup">{time}</th>
                        ))}
                      </tr>
                      <tr>
                        {TIME_PERIODS.flatMap((time) => [
                          <th key={`${time}-people`} scope="col">People</th>,
                          <th key={`${time}-minutes`} scope="col">Total minutes</th>,
                        ])}
                      </tr>
                    </thead>
                    <tbody>
                      {DAYS.map((day) => (
                        <tr key={day}>
                          <th scope="row">{day}</th>
                          {TIME_PERIODS.flatMap((time) => {
                            const key = observationKey(day, time);
                            const observation = machine.observations[key] ?? { people: "", minutes: "" };
                            return [
                              <td key={`${key}-people`}>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={observation.people}
                                  aria-label={`${machine.equipmentName || `Machine ${machineIndex + 1}`} ${day}, ${time}, people`}
                                  placeholder="People"
                                  onChange={(event) => updateObservation(machineIndex, day, time, "people", event.target.value)}
                                />
                              </td>,
                              <td key={`${key}-minutes`}>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={observation.minutes}
                                  aria-label={`${machine.equipmentName || `Machine ${machineIndex + 1}`} ${day}, ${time}, total minutes`}
                                  placeholder="Minutes"
                                  onChange={(event) => updateObservation(machineIndex, day, time, "minutes", event.target.value)}
                                />
                              </td>,
                            ];
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
            <div className="button-row">
              <button
                className="secondary"
                type="button"
                onClick={() => setMachines((current) => [...current, newMachineDraft()])}
              >
                Add another machine
              </button>
              <button type="submit">Download CSV spreadsheet</button>
            </div>
            {error && <div className="error" role="alert">{error}</div>}
            {message && <div className="success" role="status">{message}</div>}
          </form>
        </section>
      )}
    </>
  );
}

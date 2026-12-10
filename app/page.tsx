"use client";

import { DragEvent, FormEvent, MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Grade, PastMonthMachine, PastMonthReport, Result } from "@/lib/analytics";
import WeeklyDataBuilder from "./weekly-data-builder";

type UploadSummary = {
  weekStartDate: string;
  rowsSaved: number;
};

type Activity = { at: string; message: string };
type GymOption = { id: string; display_name: string; role: "admin" | "member" };
type SignedInUser = { id: string; email?: string };
type DashboardData = {
  results: Result[];
  limits: Record<string, number>;
  brokenMachines: Record<string, number>;
  placements: Record<string, { x: number; y: number }>;
  hasFloorPlan: boolean;
  pastMonth: PastMonthReport;
  events: Activity[];
  weekStarts: string[];
  selectedWeekStarts: string[];
  expectedWeekStarts: string[];
  missingWeekStarts: string[];
  dataWarnings: string[];
};

const EMPTY_DASHBOARD: DashboardData = {
  results: [],
  limits: {},
  brokenMachines: {},
  placements: {},
  hasFloorPlan: false,
  pastMonth: { weeks: [], machines: [] },
  events: [],
  weekStarts: [],
  selectedWeekStarts: [],
  expectedWeekStarts: [],
  missingWeekStarts: [],
  dataWarnings: [],
};

const TIME_NAMES = ["Early morning", "Morning", "Mid-day", "Evening", "Late-night"];

function machineKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function numberText(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function gradeText(grade: Grade | null) {
  return grade === "E" ? "E — Empty" : grade ?? "—";
}

const CHART_COLORS = ["#2f4156", "#567c8d", "#8a6c5a", "#547847", "#7b5b8c"];
const MACHINE_MARKER_COLORS = [
  "#ff595e",
  "#ffca3a",
  "#1982c4",
  "#6a4c93",
  "#00b4d8",
  "#f77f00",
  "#43aa8b",
  "#f72585",
  "#8ac926",
  "#8338ec",
];

function PastMonthLineChart({ machine, weeks }: { machine: PastMonthMachine; weeks: string[] }) {
  const width = 720;
  const height = 270;
  const margin = { top: 16, right: 18, bottom: 40, left: 52 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const values = machine.series.flatMap((series) => series.points.filter((value): value is number => value !== null));
  const maxValue = Math.max(1, ...values);
  const yMax = Math.max(1, Math.ceil(maxValue / 5) * 5);
  const x = (index: number) =>
    margin.left + (weeks.length > 1 ? (index * plotWidth) / (weeks.length - 1) : plotWidth / 2);
  const y = (value: number) => margin.top + plotHeight - (value / yMax) * plotHeight;
  const dateLabel = (date: string) =>
    new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
      .format(new Date(`${date}T00:00:00Z`));

  return (
    <div className="past-month-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${machine.equipmentName} weekly points by time of day`}
      >
        <title>{machine.equipmentName}: points by week and time of day</title>
        {[0, yMax / 2, yMax].map((tick) => (
          <g key={tick}>
            <line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} className="chart-gridline" />
            <text x={margin.left - 10} y={y(tick) + 4} textAnchor="end" className="chart-axis-label">{numberText(tick)}</text>
          </g>
        ))}
        {machine.series.map((series, seriesIndex) => {
          let drawing = false;
          let path = "";
          series.points.forEach((value, pointIndex) => {
            if (value === null) {
              drawing = false;
              return;
            }
            path += `${drawing ? "L" : "M"} ${x(pointIndex)} ${y(value)} `;
            drawing = true;
          });
          return (
            <g key={series.timeOfDay}>
              {path && (
                <path
                  d={path}
                  fill="none"
                  stroke={CHART_COLORS[seriesIndex % CHART_COLORS.length]}
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {series.points.map((value, pointIndex) => value === null ? null : (
                <circle
                  key={`${series.timeOfDay}-${pointIndex}`}
                  cx={x(pointIndex)}
                  cy={y(value)}
                  r="4"
                  fill={CHART_COLORS[seriesIndex % CHART_COLORS.length]}
                >
                  <title>{`${dateLabel(weeks[pointIndex])}, ${series.timeOfDay}: ${value.toFixed(2)} points`}</title>
                </circle>
              ))}
            </g>
          );
        })}
        {weeks.map((week, index) => (
          <text key={week} x={x(index)} y={height - 12} textAnchor="middle" className="chart-axis-label">
            {dateLabel(week)}
          </text>
        ))}
      </svg>
      <ul className="chart-legend">
        {machine.series.map((series, index) => (
          <li key={series.timeOfDay}>
            <span className="chart-legend-swatch" style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
            {series.timeOfDay}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Home() {
  const [gymId, setGymId] = useState("");
  const [gyms, setGyms] = useState<GymOption[]>([]);
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [floorPlanFile, setFloorPlanFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);
  const [uploadWarning, setUploadWarning] = useState("");
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [weeklyDragActive, setWeeklyDragActive] = useState(false);
  const [floorDragActive, setFloorDragActive] = useState(false);
  const [uploads, setUploads] = useState<UploadSummary[]>([]);
  const [dashboard, setDashboard] = useState<DashboardData>(EMPTY_DASHBOARD);
  const [weekendView, setWeekendView] = useState<"same" | "separate">("same");
  const [selectedDay, setSelectedDay] = useState<"weekday" | "weekend">("weekday");
  const [selectedTime, setSelectedTime] = useState("Early morning");
  const [selectedMachine, setSelectedMachine] = useState("");
  const [limitValues, setLimitValues] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"results" | "upload" | "past-month">("upload");
  const [loadingResults, setLoadingResults] = useState(false);
  const [floorMessage, setFloorMessage] = useState("");
  const [floorWarning, setFloorWarning] = useState("");
  const [floorError, setFloorError] = useState("");
  const [limitMessage, setLimitMessage] = useState("");
  const [limitError, setLimitError] = useState("");
  const [brokenMachinesMessage, setBrokenMachinesMessage] = useState("");
  const [brokenMachinesError, setBrokenMachinesError] = useState("");
  const mapRef = useRef<HTMLDivElement>(null);
  const requestSequence = useRef(0);

  const selectedGym = gyms.find((gym) => gym.id === gymId);
  const isAdmin = selectedGym?.role === "admin";
  const visibleTab = isAdmin ? tab : tab === "upload" ? "results" : tab;

  const currentResults = useMemo(
    () =>
      dashboard.results.filter(
        (result) => result.timeOfDay === selectedTime,
      ),
    [dashboard.results, selectedTime],
  );
  const mapResults = useMemo(
    () =>
      weekendView === "same"
        ? currentResults
        : currentResults.filter((result) => result.dayCategory === selectedDay),
    [currentResults, selectedDay, weekendView],
  );
  const machineNames = useMemo(
    () => [...new Set(dashboard.results.map((result) => result.equipmentName))].sort(),
    [dashboard.results],
  );
  const ownedCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const result of dashboard.results) {
      const key = machineKey(result.equipmentName);
      counts[key] = Math.max(counts[key] ?? 0, result.numberOwned);
    }
    return counts;
  }, [dashboard.results]);
  const backedUp = currentResults.filter((result) => result.status === "Backed up");
  const unavailableResults = currentResults.filter((result) => result.status === "Unavailable");
  const staleResults = currentResults.filter((result) => result.isStale);

  async function loadAvailableGyms() {
    setAuthLoading(true);
    try {
      const response = await fetch("/api/gyms", { cache: "no-store" });
      if (response.status === 401) {
        setUser(null);
        setGyms([]);
        setGymId("");
        return;
      }
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Your gyms could not be loaded.");
      const authorizedGyms = body.gyms as GymOption[];
      setUser(body.user as SignedInUser);
      setGyms(authorizedGyms);
      setGymId((current) =>
        authorizedGyms.some((gym) => gym.id === current) ? current : authorizedGyms[0]?.id ?? "",
      );
    } catch (loadError) {
      setAuthError(loadError instanceof Error ? loadError.message : "Your gyms could not be loaded.");
    } finally {
      setAuthLoading(false);
    }
  }

  useEffect(() => {
    void loadAvailableGyms();
  }, []);

  async function loadDashboard(selectedGymId: string, mode = weekendView) {
    const requestId = ++requestSequence.current;
    if (!selectedGymId) {
      setDashboard(EMPTY_DASHBOARD);
      setUploads([]);
      setLoadingResults(false);
      return;
    }

    setLoadingResults(true);
    try {
      const query = new URLSearchParams({
        gymId: selectedGymId,
        weekCount: "1",
        weekendView: mode,
      });
      const [resultResponse, uploadResponse] = await Promise.all([
        fetch(`/api/story1/results?${query}`),
        fetch(`/api/story1/uploads?gymId=${encodeURIComponent(selectedGymId)}`),
      ]);
      const resultBody = await resultResponse.json();
      if (!resultResponse.ok) throw new Error(resultBody.error ?? "Results could not be loaded.");
      if (requestId !== requestSequence.current) return;
      setDashboard(resultBody as DashboardData);
      if (uploadResponse.ok) setUploads(await uploadResponse.json());
    } catch (loadError) {
      if (requestId !== requestSequence.current) return;
      setDashboard(EMPTY_DASHBOARD);
      setUploads([]);
      setError(loadError instanceof Error ? loadError.message : "Results could not be loaded.");
    } finally {
      if (requestId === requestSequence.current) setLoadingResults(false);
    }
  }

  useEffect(() => {
    const timeout = window.setTimeout(
      () => loadDashboard(gymId),
      250,
    );
    return () => window.clearTimeout(timeout);
  }, [gymId, weekendView]);

  useEffect(() => {
    if (!isAdmin && tab === "upload") setTab("results");
  }, [isAdmin, tab]);

  useEffect(() => {
    setLimitValues((values) => {
      const next = { ...values };
      for (const name of machineNames) {
        const key = machineKey(name);
        next[key] ??= String(dashboard.limits[key] ?? 12);
      }
      return next;
    });
  }, [dashboard.limits, machineNames]);

  async function submitUpload(event: FormEvent) {
    event.preventDefault();
    await uploadData(false);
  }

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setAuthError("");
    try {
      const response = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "You could not be signed in.");
      setPassword("");
      await loadAvailableGyms();
    } catch (signInError) {
      setAuthError(signInError instanceof Error ? signInError.message : "You could not be signed in.");
    }
  }

  async function signOut() {
    setAuthError("");
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST" });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error ?? "You could not be signed out.");
      }
      requestSequence.current += 1;
      setUser(null);
      setGyms([]);
      setGymId("");
      setDashboard(EMPTY_DASHBOARD);
      setUploads([]);
    } catch (signOutError) {
      setAuthError(signOutError instanceof Error ? signOutError.message : "You could not be signed out.");
    }
  }

  function selectWeeklyFile(selectedFile: File | null) {
    setFile(selectedFile);
    setDuplicate(false);
    setMessage("");
    setUploadWarnings([]);
    setUploadWarning("");
    setError("");
    setBrokenMachinesMessage("");
    setBrokenMachinesError("");
  }

  function dropWeeklyFile(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setWeeklyDragActive(false);
    const droppedFiles = event.dataTransfer.files;
    if (droppedFiles.length !== 1) {
      selectWeeklyFile(null);
      setError("Drop one .xlsx or .csv file.");
      return;
    }
    const selectedFile = droppedFiles[0];
    const extension = selectedFile.name.toLowerCase().split(".").pop();
    if (extension !== "xlsx" && extension !== "csv") {
      selectWeeklyFile(null);
      setError("Choose an .xlsx or .csv file.");
      return;
    }
    selectWeeklyFile(selectedFile);
  }

  function selectFloorPlanFile(selectedFile: File | null) {
    setFloorPlanFile(selectedFile);
    setFloorMessage("");
    setFloorWarning("");
    setFloorError("");
  }

  function dropFloorPlan(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setFloorDragActive(false);
    const droppedFiles = event.dataTransfer.files;
    if (droppedFiles.length !== 1) {
      selectFloorPlanFile(null);
      setFloorError("Drop one PNG or JPG floor plan.");
      return;
    }
    const selectedFile = droppedFiles[0];
    const extension = selectedFile.name.toLowerCase().split(".").pop();
    if (extension !== "png" && extension !== "jpg" && extension !== "jpeg") {
      selectFloorPlanFile(null);
      setFloorError("Choose a PNG or JPG floor plan.");
      return;
    }
    selectFloorPlanFile(selectedFile);
  }

  async function uploadData(replaceExisting: boolean) {
    setMessage("");
    setUploadWarnings([]);
    setUploadWarning("");
    setError("");
    setDuplicate(false);
    if (!gymId) {
      setError("Choose one of your authorized gyms.");
      return;
    }
    if (!file) {
      setError("Choose an .xlsx or .csv file.");
      return;
    }

    setBusy(true);
    const form = new FormData();
    form.set("gymId", gymId);
    form.set("file", file);
    if (replaceExisting) form.set("replace", "true");

    try {
      const response = await fetch("/api/story1/upload", { method: "POST", body: form });
      const data = await response.json();
      if (response.status === 409) {
        setDuplicate(true);
        setError(data.error);
      } else if (!response.ok) {
        setError(data.error);
      } else {
        setMessage(data.message);
        setUploadWarnings(Array.isArray(data.warnings) ? data.warnings : []);
        setUploadWarning(typeof data.warning === "string" ? data.warning : "");
        await loadDashboard(gymId);
      }
    } catch {
      setError("The upload could not be completed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveLimit(name: string) {
    setLimitMessage("");
    setLimitError("");
    const limit = Number(limitValues[machineKey(name)]);
    if (!Number.isFinite(limit) || limit <= 0) {
      setLimitError(`Enter a number above 0 for ${name}.`);
      return;
    }
    try {
      const response = await fetch("/api/story1/limit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gymId, equipmentName: name, limit }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setLimitMessage(data.message);
      await loadDashboard(gymId);
    } catch (saveError) {
      setLimitError(saveError instanceof Error ? saveError.message : "The limit could not be saved.");
    }
  }

  function adjustLimit(name: string, change: number) {
    const key = machineKey(name);
    const savedLimit = dashboard.limits[key] ?? 12;
    const currentLimit = Number(limitValues[key] ?? savedLimit);
    const startingLimit = Number.isFinite(currentLimit) && currentLimit > 0 ? currentLimit : savedLimit;
    const nextLimit = Math.max(0.01, Math.round((startingLimit + change) * 100) / 100);
    setLimitValues((values) => ({ ...values, [key]: String(nextLimit) }));
    setLimitMessage("");
    setLimitError("");
  }

  async function saveBrokenMachines(name: string, value: string) {
    setBrokenMachinesMessage("");
    setBrokenMachinesError("");
    const count = Number(value);
    const owned = ownedCounts[machineKey(name)] ?? 0;
    if (!Number.isInteger(count) || count < 0 || count > owned) {
      setBrokenMachinesError(`Enter a whole number from 0 to ${owned} for ${name}.`);
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/story1/broken-machines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gymId, equipmentName: name, brokenCount: count }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setBrokenMachinesMessage(data.message);
      await loadDashboard(gymId);
    } catch (saveError) {
      setBrokenMachinesError(
        saveError instanceof Error ? saveError.message : "The broken-machine count could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function uploadFloorPlan(event: FormEvent) {
    event.preventDefault();
    setFloorMessage("");
    setFloorWarning("");
    setFloorError("");
    if (!gymId || !floorPlanFile) {
      setFloorError("Choose one of your authorized gyms and a PNG or JPG floor plan.");
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.set("gymId", gymId);
    form.set("file", floorPlanFile);
    try {
      const response = await fetch("/api/story1/floor-plan", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setFloorMessage(data.message);
      setFloorWarning(typeof data.warning === "string" ? data.warning : "");
      await loadDashboard(gymId);
    } catch (uploadError) {
      setFloorError(uploadError instanceof Error ? uploadError.message : "The floor plan could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function placeSelectedMachine(event: MouseEvent<HTMLDivElement>) {
    if (!selectedMachine || !mapRef.current) return;
    const bounds = mapRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    try {
      const response = await fetch("/api/story1/placement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gymId, equipmentName: selectedMachine, x, y }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setFloorMessage(data.message);
      setSelectedMachine("");
      await loadDashboard(gymId);
    } catch (placeError) {
      setFloorError(placeError instanceof Error ? placeError.message : "The machine position could not be saved.");
    }
  }

  if (authLoading) {
    return (
      <main>
        <header className="topbar">
          <div>
            <img className="brand-logo" src="/gymop-logo.png" alt="GymOP" />
            <h1>Gym Equipment Congestion Grader</h1>
          </div>
        </header>
        <p role="status">Checking your sign-in...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main>
        <header className="topbar">
          <div>
            <img className="brand-logo" src="/gymop-logo.png" alt="GymOP" />
            <h1>Gym Equipment Congestion Grader</h1>
          </div>
        </header>
        <section className="card auth-card">
          <p className="eyebrow">GymOP account</p>
          <h2>Sign in</h2>
          <p>Use the account provided by your GymOP administrator.</p>
          <form className="stack" onSubmit={signIn}>
            <div>
              <label htmlFor="accountEmail">Email</label>
              <input
                id="accountEmail"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="accountPassword">Password</label>
              <input
                id="accountPassword"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            {authError && <div className="error" role="alert">{authError}</div>}
            <button type="submit">Sign in</button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main>
      <header className="topbar">
        <div>
          <img className="brand-logo" src="/gymop-logo.png" alt="GymOP" />
          <h1>Gym Equipment Congestion Grader</h1>
        </div>
        <div className="account-controls">
          <span>{user.email}</span>
          <button className="secondary" type="button" onClick={signOut}>Sign out</button>
        </div>
      </header>

      <div className="gym-name-row">
        <div className="privacy-notice" role="note">
          Only gyms assigned to your signed-in account appear here. Your access is checked again for every request.
        </div>
        <div className="gym-picker">
          <label htmlFor="gymId">Gym</label>
          <select
            id="gymId"
            value={gymId}
            onChange={(event) => {
              requestSequence.current += 1;
              setLoadingResults(false);
              setGymId(event.target.value);
              setDashboard(EMPTY_DASHBOARD);
              setUploads([]);
              setMessage("");
              setUploadWarnings([]);
              setUploadWarning("");
              setError("");
            }}
            disabled={!gyms.length}
          >
            <option value="">{gyms.length ? "Choose a gym" : "No gyms assigned"}</option>
            {gyms.map((gym) => <option key={gym.id} value={gym.id}>{gym.display_name}</option>)}
          </select>
        </div>
      </div>

      <div className="dashboard-layout">
        <nav className="tabs" aria-label="Main sections">
          {isAdmin && (
            <button className={visibleTab === "upload" ? "active" : ""} onClick={() => setTab("upload")}>
              Upload Weekly Data
            </button>
          )}
          <button className={visibleTab === "results" ? "active" : ""} onClick={() => setTab("results")}>
            Results and Recommendations
          </button>
          <button className={visibleTab === "past-month" ? "active" : ""} onClick={() => setTab("past-month")}>
            Past Month Report
          </button>
        </nav>

        <div className="dashboard-content">
      {authError && <div className="error" role="alert">{authError}</div>}
      {user && gyms.length === 0 && (
        <section className="empty card">
          <h2>No gym access assigned</h2>
          <p>Ask a GymOP administrator to assign your account to a gym.</p>
        </section>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {staleResults.length > 0 && (
        <div className="warning" role="status">
          These equipment/time results are based on observations more than two weeks old: {staleResults.map((result) => `${result.equipmentName} (${result.timeOfDay}, ${result.dayCategory})`).join(", ")}. Review them before making decisions.
        </div>
      )}

      {visibleTab === "upload" ? (
        <div className="grid-two">
          <section className="card">
            <p className="eyebrow">Story 1</p>
            <h2>Upload weekly data</h2>
            <p>Use daily rows for Monday through Sunday. Optional columns can record units available during breakdowns or mark closures. See the upload guide for the exact format.</p>
            <form onSubmit={submitUpload} className="stack">
              <div
                className={`drop-zone${weeklyDragActive ? " is-dragging" : ""}`}
                onDragEnter={(event) => { event.preventDefault(); setWeeklyDragActive(true); }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) setWeeklyDragActive(false);
                }}
                onDrop={dropWeeklyFile}
              >
                <label htmlFor="weeklyFile">Weekly spreadsheet (.xlsx or .csv)</label>
                <p className="drop-zone-copy">Drag and drop a spreadsheet here, or choose a file below.</p>
                <input
                  id="weeklyFile"
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(event) => selectWeeklyFile(event.target.files?.[0] ?? null)}
                />
                {file && <p className="selected-file">Selected: {file.name}</p>}
              </div>
              {duplicate ? (
                <div className="decision" role="alert">
                  <p><strong>That week already exists.</strong></p>
                  <div className="button-row">
                    <button type="button" onClick={() => uploadData(true)} disabled={busy}>
                      Replace this week&apos;s data
                    </button>
                    <button type="button" className="secondary" onClick={() => { setDuplicate(false); setError(""); }}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button type="submit" disabled={busy}>
                  {busy ? "Checking file..." : "Upload spreadsheet"}
                </button>
              )}
            </form>
            <WeeklyDataBuilder />
            {message && <div className="success" role="status">{message}</div>}
            {uploadWarning && <div className="warning" role="status">{uploadWarning}</div>}
            {uploadWarnings.length > 0 && (
              <div className="warning" role="status">
                <strong>Review these data warnings:</strong>{"\n"}{uploadWarnings.join("\n")}
              </div>
            )}
            {error && <div className="error" role="alert">{error}</div>}
            {uploads.length > 0 && (
              <div className="saved">
                <h3>Saved weeks</h3>
                <ul>
                  {uploads.map((upload) => (
                    <li key={upload.weekStartDate}>
                      Week starting {upload.weekStartDate}: {upload.rowsSaved} rows
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="card">
            <p className="eyebrow">Story 4</p>
            <h2>Floor plan</h2>
            <p>Upload a PNG or JPG image up to 10 MB, then place machines on it.</p>
            <form onSubmit={uploadFloorPlan} className="stack">
              <div
                className={`drop-zone${floorDragActive ? " is-dragging" : ""}`}
                onDragEnter={(event) => { event.preventDefault(); setFloorDragActive(true); }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) setFloorDragActive(false);
                }}
                onDrop={dropFloorPlan}
              >
                <label htmlFor="floorFile">Choose a floor plan</label>
                <p className="drop-zone-copy">Drag and drop a PNG or JPG here, or choose a file below.</p>
                <input
                  id="floorFile"
                  type="file"
                  accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                  onChange={(event) => selectFloorPlanFile(event.target.files?.[0] ?? null)}
                />
                {floorPlanFile && <p className="selected-file">Selected: {floorPlanFile.name}</p>}
              </div>
              <button type="submit" disabled={busy}>{busy ? "Saving..." : "Upload floor plan"}</button>
            </form>
            {floorMessage && <div className="success" role="status">{floorMessage}</div>}
            {floorWarning && <div className="warning" role="status">{floorWarning}</div>}
            {floorError && <div className="error" role="alert">{floorError}</div>}
          </section>
        </div>
      ) : visibleTab === "results" ? (
        <>
          <section className="controls card">
            <div className="control">
              <label htmlFor="weekendView">Weekday and weekend view</label>
              <select
                id="weekendView"
                value={weekendView}
                onChange={(event) => setWeekendView(event.target.value as "same" | "separate")}
              >
                <option value="same">Combined (4 weekdays : 3 weekend days)</option>
                <option value="separate">Show weekdays and weekends separately</option>
              </select>
            </div>
            {weekendView === "separate" && (
              <div className="control">
                <label htmlFor="selectedDay">Show on floor plan</label>
                <select
                  id="selectedDay"
                  value={selectedDay}
                  onChange={(event) => setSelectedDay(event.target.value as "weekday" | "weekend")}
                >
                  <option value="weekday">Weekdays (Monday–Thursday)</option>
                  <option value="weekend">Weekends (Friday–Sunday)</option>
                </select>
              </div>
            )}
            <div className="control">
              <label htmlFor="timeOfDay">Time of day</label>
              <select
                id="timeOfDay"
                value={selectedTime}
                onChange={(event) => setSelectedTime(event.target.value)}
              >
                {TIME_NAMES.map((time) => <option key={time}>{time}</option>)}
              </select>
            </div>
          </section>

          {loadingResults && <p className="muted">Loading your gym&apos;s results...</p>}
          {!loadingResults && dashboard.dataWarnings.length > 0 && (
            <div className="warning" role="status">
              <strong>Data-quality warnings for the selected period:</strong>{"\n"}{dashboard.dataWarnings.join("\n")}
            </div>
          )}
          {!loadingResults && dashboard.results.length === 0 ? (
            <section className="empty card">
              <h2>{dashboard.weekStarts.length ? "No usable open observations in this period" : "No weekly data yet"}</h2>
              <p>{dashboard.weekStarts.length
                ? "The selected period contains only closed or unavailable observations. Upload or select another week to calculate utilization."
                : "Upload a valid weekly spreadsheet to see machine scores and recommendations."}</p>
              {isAdmin && <button onClick={() => setTab("upload")}>Go to upload</button>}
            </section>
          ) : (
            <>
              <section className="recommendations">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">Recommendations</p>
                    <h2>{backedUp.length ? "Machines to review for capacity" : unavailableResults.length ? "Some equipment is unavailable" : "No machines are backed up"}</h2>
                    {dashboard.selectedWeekStarts.length > 0 && (
                      <p className="muted">
                        Based on {dashboard.selectedWeekStarts.length} uploaded week(s): {dashboard.selectedWeekStarts[dashboard.selectedWeekStarts.length - 1]} through {dashboard.selectedWeekStarts[0]}.
                      </p>
                    )}
                  </div>
                  <span className="badge">{selectedTime}</span>
                </div>
                {backedUp.length ? (
                  <div className="recommendation-grid">
                    {backedUp.map((result) => (
                      <article className="recommendation-card" key={`${result.equipmentName}-${result.dayCategory}`}>
                        <div className="status-line"><span className="status-dot backed" /> Backed up</div>
                        <h3>{result.recommendation}</h3>
                        {result.dayCategory !== "same" && (
                          <p className="muted">{result.dayCategory === "weekday" ? "Weekdays" : "Weekends"}</p>
                        )}
                        <p>
                          Estimated capacity gap: <strong>{result.extraMachines}</strong> unit{result.extraMachines === 1 ? "" : "s"}. Check whether repairing unavailable units could address the gap before purchasing.
                        </p>
                        <p className="supporting">Weeks used: {result.weeksIncludedDates.join(", ")}.{" "}
                          {numberText(result.peoplePerHour)} people/hour · {numberText(result.minutesPerPerson)} minutes/person ·
                          {" "}{result.points.toFixed(2)} points · limit {numberText(result.limit)} · {numberText(result.numberAvailable)} available of {numberText(result.numberOwned)} owned
                        </p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="plain-message">{unavailableResults.length
                    ? "No available units could be scored for this time of day and view. Check the recorded maintenance/availability status."
                    : "No machines are backed up for this time of day and view."}</p>
                )}
                <p className="muted">These are rule-based utilization estimates, not measured wait times. Review local conditions before buying or removing equipment.</p>
              </section>

              <section className="card">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">Scores</p>
                    <h2>Machine results</h2>
                    <p className="muted">Points = (minutes/person ÷ 5) × people/hour ÷ machines available. A machine is flagged only when points exceed its limit. Unavailable equipment is not scored.</p>
                  </div>
                </div>
                {currentResults.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Rank</th><th>Machine</th><th>Day group</th><th>People/hour</th>
                          <th>Minutes/person</th><th>Weeks used</th><th>Points</th><th>Limit</th><th>Grade</th><th>Available</th><th>Owned</th><th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {currentResults.map((result) => (
                          <tr key={`${result.equipmentName}-${result.dayCategory}`}>
                            <td>{result.rank ?? "—"}</td>
                            <td>{result.equipmentName}{result.isStale && <span className="stale-badge">Stale</span>}</td>
                            <td>{result.dayCategory === "same" ? "Combined" : result.dayCategory}</td>
                            <td>{numberText(result.peoplePerHour)}</td>
                            <td>{numberText(result.minutesPerPerson)}</td>
                            <td>{result.weeksIncludedDates.join(", ")}</td>
                            <td>{result.status === "Unavailable" ? "—" : result.points.toFixed(2)}</td>
                            <td>{numberText(result.limit)}</td>
                            <td>
                              <span className={`grade-badge${result.grade ? ` grade-${result.grade.toLowerCase()}` : ""}`}>
                                {gradeText(result.grade)}
                              </span>
                            </td>
                            <td>{numberText(result.numberAvailable)}</td>
                            <td>{numberText(result.numberOwned)}</td>
                            <td>
                              <span className={`status-label ${result.status === "Backed up" ? "is-backed" : result.status === "Unavailable" ? "is-unavailable" : "is-clear"}`}>
                                {result.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="plain-message">There is no data for this time of day and day group yet.</p>
                )}
              </section>

              <section className="grid-two">
                {isAdmin && (
                <section className="card">
                  <p className="eyebrow limit-section-eyebrow">Machine limits</p>
                  <h2 className="limit-section-title">Manage limits to accurately display busy machines</h2>
                  <p>
                    GymOP gives each machine points based on the data you upload. The cutoff controls when the app
                    labels it “Backed up.” A higher cutoff means fewer results are flagged; a lower cutoff means more.
                    This changes the app’s labels and recommendations, not actual machine use or wait times. New
                    machines start at 12.
                  </p>
                  <p className="muted">
                    Broken-machine counts reduce available units in current scores. Past-month history continues to
                    use availability recorded in each weekly upload.
                  </p>
                  {machineNames.length ? (
                    <div className="limit-list">
                      {machineNames.map((name) => {
                        const key = machineKey(name);
                        const limitValue = limitValues[key] ?? String(dashboard.limits[key] ?? 12);
                        const draftLimit = Number(limitValue);
                        const previewResult = mapResults.find((result) => machineKey(result.equipmentName) === key);
                        const hasValidDraftLimit = Number.isFinite(draftLimit) && draftLimit > 0;
                        return (
                          <div className="limit-row" key={key}>
                            <label className="limit-machine" htmlFor={`limit-${key}`}>{name}</label>
                            <div className="limit-adjuster">
                              <button
                                className="secondary"
                                type="button"
                                aria-label={`Lower ${name} cutoff by 1 point`}
                                onClick={() => adjustLimit(name, -1)}
                              >
                                -1
                              </button>
                              <input
                                id={`limit-${key}`}
                                type="number"
                                min="0.01"
                                step="any"
                                aria-label={`${name} cutoff in points`}
                                value={limitValue}
                                onChange={(event) => setLimitValues((values) => ({ ...values, [key]: event.target.value }))}
                              />
                              <button
                                className="secondary"
                                type="button"
                                aria-label={`Raise ${name} cutoff by 1 point`}
                                onClick={() => adjustLimit(name, 1)}
                              >
                                +1
                              </button>
                              <button type="button" onClick={() => saveLimit(name)}>Save cutoff</button>
                            </div>
                            <div className="limit-preview" aria-live="polite">
                              {previewResult?.status === "Unavailable" ? (
                                <span>{selectedTime} score: no score because no machines were available.</span>
                              ) : previewResult && hasValidDraftLimit ? (
                                <span>
                                  {selectedTime} score: <strong>{previewResult.points.toFixed(2)} points</strong>.
                                  With a cutoff of {numberText(draftLimit)}, preview:{" "}
                                  <strong>{previewResult.points > draftLimit ? "Backed up" : "Not backed up"}</strong>.
                                </span>
                              ) : !hasValidDraftLimit ? (
                                <span>Enter a cutoff above 0 to preview the result.</span>
                              ) : (
                                <span>No score is available for {selectedTime} in this view.</span>
                              )}
                            </div>
                            <div className="broken-count-row">
                              <label htmlFor={`broken-${key}`}>Broken machines now (of {ownedCounts[key] ?? 0} owned)</label>
                              <select
                                id={`broken-${key}`}
                                value={String(Math.min(dashboard.brokenMachines[key] ?? 0, ownedCounts[key] ?? 0))}
                                onChange={(event) => saveBrokenMachines(name, event.target.value)}
                                disabled={busy}
                              >
                                {Array.from({ length: (ownedCounts[key] ?? 0) + 1 }, (_, count) => (
                                  <option key={count} value={count}>{count}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : <p>No machines found.</p>}
                  {limitMessage && <div className="success" role="status">{limitMessage}</div>}
                  {limitError && <div className="error" role="alert">{limitError}</div>}
                  {brokenMachinesMessage && <div className="success" role="status">{brokenMachinesMessage}</div>}
                  {brokenMachinesError && <div className="error" role="alert">{brokenMachinesError}</div>}
                </section>
                )}

                <section className="card">
                  <p className="eyebrow">Activity</p>
                  <h2>Recent changes</h2>
                  {dashboard.events.length ? (
                    <ul className="activity-list">
                      {dashboard.events.map((event, index) => (
                        <li key={`${event.at}-${index}`}>
                          <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>
                          <span>{event.message}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p>No uploads or changes have been recorded yet.</p>}
                </section>
              </section>

              <section className="card">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">Floor plan</p>
                    <h2>Machine locations</h2>
                  </div>
                  {isAdmin && (
                    <button className="secondary" onClick={() => setTab("upload")}>Upload or replace floor plan</button>
                  )}
                </div>
                {!dashboard.hasFloorPlan ? (
                  <div className="empty-inline">
                    <p>There is no floor plan yet. Upload one to place machines on your gym map.</p>
                    <button onClick={() => setTab("upload")}>Upload floor plan</button>
                  </div>
                ) : (
                  <>
                    <p>Select a machine, then click where it belongs on the floor plan. Status is shown with text and color.</p>
                    {isAdmin && machineNames.length > 0 && (
                      <div className="placement-controls">
                        <label htmlFor="machineToPlace">Machine to place</label>
                        <select
                          id="machineToPlace"
                          value={selectedMachine}
                          onChange={(event) => setSelectedMachine(event.target.value)}
                        >
                          <option value="">Choose a machine</option>
                          {machineNames.map((name) => <option key={name}>{name}</option>)}
                        </select>
                        {selectedMachine && <span>Now click its location on the floor plan.</span>}
                      </div>
                    )}
                    <div className="map-layout">
                      <div
                        className={`floor-plan ${selectedMachine ? "can-place" : ""}`}
                        ref={mapRef}
                        onClick={isAdmin ? placeSelectedMachine : undefined}
                        role={selectedMachine ? "button" : undefined}
                        tabIndex={selectedMachine && isAdmin ? 0 : undefined}
                      >
                        {/* The image is served through the app so the storage address stays private. */}
                        <img src={`/api/story1/floor-plan?gymId=${encodeURIComponent(gymId)}`} alt="Gym floor plan" />
                        {mapResults.map((result) => {
                          const position = dashboard.placements[machineKey(result.equipmentName)];
                          if (!position) return null;
                          const machineIndex = machineNames.findIndex(
                            (name) => machineKey(name) === machineKey(result.equipmentName),
                          );
                          return (
                            <span
                              key={`${result.equipmentName}-${result.dayCategory}`}
                              className="map-marker"
                              style={{
                                left: `${position.x * 100}%`,
                                top: `${position.y * 100}%`,
                                backgroundColor: MACHINE_MARKER_COLORS[machineIndex % MACHINE_MARKER_COLORS.length],
                              }}
                              role="img"
                              aria-label={`${result.equipmentName}: ${result.status}`}
                              title={`${result.equipmentName}: ${result.status}`}
                              onClick={(event) => event.stopPropagation()}
                            />
                          );
                        })}
                      </div>
                      <div className="machine-status">
                        <h3>{selectedTime} machine key and status</h3>
                        <p className="muted">Dot colors identify machines; status is listed beside each name.</p>
                        {machineNames.map((name, machineIndex) => {
                          const result = mapResults.find(
                            (item) => machineKey(item.equipmentName) === machineKey(name),
                          );
                          return (
                            <div className="machine-status-row" key={`${name}-status`}>
                              <span
                                className="machine-dot"
                                style={{ backgroundColor: MACHINE_MARKER_COLORS[machineIndex % MACHINE_MARKER_COLORS.length] }}
                                aria-hidden="true"
                              />
                              <span>{name}</span>
                              <strong>{result?.status ?? "No data for this time"}</strong>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </>
      ) : (
        <section className="past-month-page">
          <section className="card">
            <p className="eyebrow">Monthly utilization</p>
            <h2>Past Month Report</h2>
            <p>Weekly points are shown by time of day for the four calendar weeks ending with the latest uploaded week. Missing and unavailable observations are not counted as zero.</p>
            {dashboard.pastMonth.weeks.length > 0 && (
              <p className="muted">
                Reporting weeks: {dashboard.pastMonth.weeks[0]} through {dashboard.pastMonth.weeks[dashboard.pastMonth.weeks.length - 1]}.
              </p>
            )}
          </section>
          {!gymId ? (
            <section className="empty card">
              <h2>Choose a gym</h2>
              <p>Select one of your authorized gyms above to view its past month report.</p>
            </section>
          ) : loadingResults ? (
            <p className="muted">Loading the past month report...</p>
          ) : dashboard.pastMonth.machines.length ? (
            <div className="past-month-list">
              {dashboard.pastMonth.machines.map((machine) => {
                return (
                  <article className="card past-month-machine" key={machine.equipmentName}>
                    <div className="past-month-chart-panel">
                      <h3>{machine.equipmentName}</h3>
                      <PastMonthLineChart machine={machine} weeks={dashboard.pastMonth.weeks} />
                      <p className="muted">{machine.weeksIncluded} of 4 weeks had usable observations.</p>
                    </div>
                    <aside className="past-month-recommendation">
                      <p className="eyebrow">Monthly grade</p>
                      <span className={`grade-badge grade-${machine.grade.toLowerCase()}`}>{gradeText(machine.grade)}</span>
                      <h3>{machine.recommendation}</h3>
                      <p>
                        Busiest band: {machine.peakTimeOfDay}, averaging{" "}
                        {numberText(machine.peakAveragePoints)} of {numberText(machine.peakLimit)} points
                        {" "}({Math.round((machine.peakAveragePoints / machine.peakLimit) * 100)}% of limit).
                      </p>
                      {machine.redFlag && (
                        <p className="red-flag">
                          RED FLAG: {machine.brokenCount} of {machine.numberOwned} units marked broken.
                        </p>
                      )}
                    </aside>
                  </article>
                );
              })}
            </div>
          ) : (
            <section className="empty card">
              <h2>No usable monthly data</h2>
              <p>No machines had available observations in the four-week reporting window. Missing data and unavailable equipment are not graded Empty.</p>
            </section>
          )}
        </section>
      )}
        </div>
      </div>
    </main>
  );
}

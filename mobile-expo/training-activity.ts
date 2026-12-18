export type TrainingActivitySession = {
  date: string;
  durationMinutes: number;
  trimpScore: number;
};

export type TrainingActivityDay = { key: string; label: string; minutes: number };

export type TrainingActivitySummary = {
  sessions: number;
  minutes: number;
  trimp: number;
  activeDays: number;
  currentStreak: number;
  days: TrainingActivityDay[];
};

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function summarizeTrainingActivity(
  history: TrainingActivitySession[],
  now = new Date(),
): TrainingActivitySummary {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const minutesByDay = new Map<string, number>();
  const activeDateKeys = new Set<string>();
  let sessions = 0;
  let minutes = 0;
  let trimp = 0;

  for (const session of history) {
    const dateKey = typeof session.date === "string" ? session.date.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    const [year, month, day] = dateKey.split("-").map(Number);
    const sessionDay = new Date(year, month - 1, day);
    if (localDateKey(sessionDay) !== dateKey || sessionDay > today) continue;

    activeDateKeys.add(dateKey);
    if (sessionDay < monday) continue;
    const duration = Number.isFinite(session.durationMinutes) ? Math.max(0, session.durationMinutes) : 0;
    minutesByDay.set(dateKey, (minutesByDay.get(dateKey) || 0) + duration);
    sessions += 1;
    minutes += duration;
    trimp += Number.isFinite(session.trimpScore) ? Math.max(0, session.trimpScore) : 0;
  }

  let currentStreak = 0;
  const streakDay = new Date(today);
  if (!activeDateKeys.has(localDateKey(streakDay))) streakDay.setDate(streakDay.getDate() - 1);
  for (let checked = 0; checked < 366 && activeDateKeys.has(localDateKey(streakDay)); checked += 1) {
    currentStreak += 1;
    streakDay.setDate(streakDay.getDate() - 1);
  }

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    return {
      key: localDateKey(date),
      label: date.toLocaleDateString("es-ES", { weekday: "short" }).slice(0, 2),
      minutes: minutesByDay.get(localDateKey(date)) || 0,
    };
  });

  return {
    sessions,
    minutes,
    trimp: Math.round(trimp),
    activeDays: minutesByDay.size,
    currentStreak,
    days,
  };
}

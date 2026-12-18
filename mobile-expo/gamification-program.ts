export type GamificationChild = { athleteId: string; name: string };
export type GamificationProgramData = {
  participants: Array<{id:string;name:string;photoUrl:string|null;eligible:boolean;blockedReason?:string;canEnable?:boolean}>;
  groups: Array<{id:string;name:string;enabled:boolean;active:boolean;athleteIds:string[]}>;
  canContractStory:boolean;canConfigureGroups:boolean;
  clubId: string; month: string; canManage: boolean; family: boolean;
  athlete: { id: string; name: string } | null;
  story: { contracted:boolean; enabled: boolean; title: string; content: string }; reward: string;
  ranking: Array<{ athleteId?: string; label: string; rank: number; points: number; own: boolean }>;
  ledger: Array<{ id: string; points: number; reason: string; created_at: string }>;
  messages: Array<{ id: string; points_lost: number; reason: string; created_at: string; read_at: string | null }>;
  guardianLinks: Array<{ id: string; athlete_guardian_consents: { guardian_name: string } }>;
};
export function gamificationPath(month: string, athleteId = "", clubId = "") {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Mes no válido; utiliza AAAA-MM.");
  return `gamification/program?month=${encodeURIComponent(month)}${athleteId ? `&athleteId=${encodeURIComponent(athleteId)}` : ""}${clubId ? `&clubId=${encodeURIComponent(clubId)}` : ""}`;
}
export function manualPoints(points: string, deduct: boolean, reason: string, notify: boolean) {
  const count = Number(points);
  if (!Number.isInteger(count) || count < 1 || count > 10) throw new Error("Indica entre 1 y 10 puntos enteros.");
  if (reason.length > 1000 || (deduct && !reason.trim())) throw new Error("El motivo es obligatorio al restar y admite hasta 1000 caracteres.");
  return { points: deduct ? -count : count, reason: reason.trim(), notifyGuardians: deduct && notify };
}
export function gamificationRequestId() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => { const value = Math.floor(Math.random() * 16); return (char === "x" ? value : (value & 3) | 8).toString(16); });
}
export function guardianToken(value: string) {
  const token = value.includes("token=") ? new URL(value).searchParams.get("token") || "" : value.trim();
  if (!/^[a-f0-9]{64}$/i.test(token)) throw new Error("Enlace de consentimiento no válido.");
  return token;
}

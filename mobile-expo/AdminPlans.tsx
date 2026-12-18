import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Text, TextInput, TouchableOpacity, View } from "react-native";
import { fetchApi } from "./api";

type PlanUser = {
  id: string;
  name: string;
  email: string;
  username: string;
  role: string;
  clubId: string | null;
  clubName: string;
  clubPlan: "FREE" | "SEMIPRO" | "PRO" | null;
  clubPlanManual: boolean;
  athletePlanActive: boolean;
  athletePlanSource: "MANUAL" | "STRIPE" | null;
};

const C = { card: "#0d1117", border: "#1e2530", accent: "#e63946", blue: "#4cc9f0", text: "#e8eaf0", muted: "#8892a4", surface: "#161c27" };
const ROLE_LABELS: Record<string, string> = { ADMIN: "Admin", CLUB: "Club", COACH: "Entrenador", ATHLETE: "Atleta", EXTERNAL_CLUB: "Club externo" };
const PLAN_LABELS: Record<string, string> = { FREE: "Gratis", SEMIPRO: "Semipro", PRO: "Pro", ATLETA: "Plan atleta" };
const PAGE = 20;

function effectivePlan(user: PlanUser): string | null {
  if (user.role === "ATHLETE") return user.athletePlanActive ? "ATLETA" : user.clubPlan || "FREE";
  return user.clubPlan;
}

function Chip({ label, active, onPress, disabled }: { label: string; active: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: active ? C.blue : C.border, backgroundColor: active ? "#0c4a6e" : C.surface, opacity: disabled ? 0.5 : 1 }}
    >
      <Text style={{ color: active ? "#e0f2fe" : C.muted, fontSize: 12, fontWeight: "700" }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function AdminPlans() {
  const [users, setUsers] = useState<PlanUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [planFilter, setPlanFilter] = useState("ALL");
  const [visible, setVisible] = useState(PAGE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchApi("admin/plans");
      setUsers(result.data as PlanUser[]);
      setError("");
    } catch (e: any) {
      setError(e?.message || "No se pudieron cargar los planes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async (user: PlanUser, body: Record<string, unknown>) => {
    setSavingId(user.id);
    try {
      await fetchApi("admin/plans", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      await load();
    } catch (e: any) {
      Alert.alert("No se pudo guardar", e?.message || "Error desconocido.");
    } finally {
      setSavingId(null);
    }
  };

  const setClubPlan = (user: PlanUser, plan: string | null) => {
    const apply = () => void save(user, { scope: "CLUB", clubId: user.clubId, plan });
    const members = users.filter((item) => item.clubId === user.clubId).length;
    if (members > 1) {
      Alert.alert("Plan del club", `Este plan es del club «${user.clubName}» y afecta a sus ${members} usuarios. ¿Continuar?`, [
        { text: "Cancelar", style: "cancel" },
        { text: "Cambiar", onPress: apply },
      ]);
    } else {
      apply();
    }
  };

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return users.filter((user) => {
      if (roleFilter !== "ALL" && user.role !== roleFilter) return false;
      if (planFilter !== "ALL" && effectivePlan(user) !== planFilter) return false;
      if (!term) return true;
      return [user.name, user.email, user.username, user.clubName].some((value) => value?.toLowerCase().includes(term));
    });
  }, [users, search, roleFilter, planFilter]);

  return (
    <View>
      <Text style={{ fontSize: 13, color: C.muted, fontWeight: "700", letterSpacing: 1, marginTop: 16, marginBottom: 10 }}>🏷️ Gestión de planes</Text>
      <TextInput
        value={search}
        onChangeText={(value) => { setSearch(value); setVisible(PAGE); }}
        placeholder="Buscar por nombre, usuario, email o club"
        placeholderTextColor={C.muted}
        autoCapitalize="none"
        style={{ backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 10, color: C.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 }}
      />
      <Text style={{ color: C.muted, fontSize: 11, marginTop: 12, marginBottom: 6 }}>Rol</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {["ALL", "CLUB", "COACH", "ATHLETE"].map((value) => (
          <Chip key={value} label={value === "ALL" ? "Todos" : ROLE_LABELS[value]} active={roleFilter === value} onPress={() => { setRoleFilter(value); setVisible(PAGE); }} />
        ))}
      </View>
      <Text style={{ color: C.muted, fontSize: 11, marginTop: 12, marginBottom: 6 }}>Plan</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {["ALL", "FREE", "SEMIPRO", "PRO", "ATLETA"].map((value) => (
          <Chip key={value} label={value === "ALL" ? "Todos" : PLAN_LABELS[value]} active={planFilter === value} onPress={() => { setPlanFilter(value); setVisible(PAGE); }} />
        ))}
      </View>

      {error ? <Text style={{ color: "#fca5a5", fontSize: 12, marginTop: 12 }}>{error}</Text> : null}
      {loading && users.length === 0 ? <ActivityIndicator color={C.accent} style={{ marginTop: 24 }} /> : null}
      <Text style={{ color: C.muted, fontSize: 11, marginTop: 14, marginBottom: 8 }}>{filtered.length} usuario{filtered.length === 1 ? "" : "s"}</Text>

      {filtered.slice(0, visible).map((user) => {
        const plan = effectivePlan(user);
        const busy = savingId === user.id;
        return (
          <View key={user.id} style={{ backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 10 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 14, fontWeight: "700" }}>{user.name}</Text>
                <Text style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>
                  {ROLE_LABELS[user.role] || user.role}{user.clubName ? ` · ${user.clubName}` : ""}
                </Text>
                <Text style={{ color: C.muted, fontSize: 11 }}>{user.username ? `@${user.username} · ` : ""}{user.email}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={{ color: C.blue, fontSize: 12, fontWeight: "800" }}>{plan ? PLAN_LABELS[plan] : "—"}</Text>
                <Text style={{ color: C.muted, fontSize: 10 }}>
                  {user.role === "ATHLETE" && user.athletePlanActive ? (user.athletePlanSource === "MANUAL" ? "manual" : "pago") : user.role !== "ATHLETE" && user.clubPlanManual ? "manual" : ""}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12, alignItems: "center" }}>
              {user.role === "ATHLETE" ? (
                <>
                  <Chip label="Sin plan" active={!user.athletePlanActive} disabled={busy} onPress={() => void save(user, { scope: "ATHLETE", userId: user.id, active: false })} />
                  <Chip label="Plan atleta" active={user.athletePlanActive} disabled={busy} onPress={() => void save(user, { scope: "ATHLETE", userId: user.id, active: true })} />
                </>
              ) : user.clubId && user.clubPlan ? (
                <>
                  <Chip label="Auto" active={!user.clubPlanManual} disabled={busy} onPress={() => setClubPlan(user, null)} />
                  {(["FREE", "SEMIPRO", "PRO"] as const).map((value) => (
                    <Chip key={value} label={PLAN_LABELS[value]} active={user.clubPlanManual && user.clubPlan === value} disabled={busy} onPress={() => setClubPlan(user, value)} />
                  ))}
                </>
              ) : (
                <Text style={{ color: C.muted, fontSize: 11 }}>Sin plan asignable</Text>
              )}
              {busy ? <ActivityIndicator size="small" color={C.blue} /> : null}
            </View>
          </View>
        );
      })}

      {filtered.length > visible ? (
        <TouchableOpacity onPress={() => setVisible((count) => count + PAGE)} accessibilityRole="button" style={{ paddingVertical: 12, alignItems: "center" }}>
          <Text style={{ color: C.blue, fontWeight: "700", fontSize: 13 }}>Ver más</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

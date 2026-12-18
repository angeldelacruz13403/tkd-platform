import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { fetchApi } from "./api";

type Drill = {
  id: string;
  title: string;
  category: "Técnica" | "Táctica" | "Condición física";
  level: "Inicial" | "Intermedio" | "Avanzado";
  durationMinutes: number;
  equipment: string;
  objective: string;
  instructions: string;
  coachingCues: string[];
};

type DrillCategory = "Todos" | Drill["category"];
const categories: DrillCategory[] = ["Todos", "Técnica", "Táctica", "Condición física"];

export default function DrillLibrary() {
  const [drills, setDrills] = useState<Drill[]>([]);
  const [completedToday, setCompletedToday] = useState<string[]>([]);
  const [category, setCategory] = useState<DrillCategory>("Todos");
  const [expandedDrillId, setExpandedDrillId] = useState("");
  const [gamificationEnabled, setGamificationEnabled] = useState(false);
  const [xpPerDrill, setXpPerDrill] = useState(5);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchApi("drills");
      setDrills(Array.isArray(result.data) ? result.data : []);
      setCompletedToday(Array.isArray(result.completedToday) ? result.completedToday : []);
      setGamificationEnabled(Boolean(result.gamificationEnabled));
      setXpPerDrill(Number.isInteger(result.xpPerDrill) ? result.xpPerDrill : 0);
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo cargar la biblioteca de drills.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleDrills = useMemo(
    () => category === "Todos" ? drills : drills.filter((drill) => drill.category === category),
    [category, drills],
  );

  const complete = async (drill: Drill) => {
    setSavingId(drill.id);
    setError("");
    setMessage("");
    try {
      const result = await fetchApi("drills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drillId: drill.id }),
      });
      setCompletedToday((current) => [...new Set([...current, drill.id])]);
      setMessage(result.xpAwarded > 0
        ? `Drill registrado: +${result.xpAwarded} XP.`
        : "Drill registrado. La gamificación aún no está activada para esta ficha.");
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo registrar el drill.");
    } finally {
      setSavingId("");
    }
  };

  return (
    <View style={{ backgroundColor: "#0b111e", borderRadius: 16, borderWidth: 1, borderColor: "#1e293b", padding: 16, marginBottom: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: "#f8fafc", fontSize: 13, fontWeight: "800" }}>BIBLIOTECA DE DRILLS WT</Text>
          <Text style={{ color: "#94a3b8", fontSize: 11, lineHeight: 16, marginTop: 4 }}>
            Elige una rutina, consulta su dosificación y registra una vez al día cada drill completado.
          </Text>
        </View>
        <TouchableOpacity onPress={() => void load()} accessibilityLabel="Actualizar biblioteca" style={{ padding: 8 }}>
          <Text style={{ color: "#38bdf8", fontWeight: "800" }}>Actualizar</Text>
        </TouchableOpacity>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
        {categories.map((item) => (
          <TouchableOpacity key={item} onPress={() => setCategory(item)} style={{ borderRadius: 16, borderWidth: 1, borderColor: category === item ? "#38bdf8" : "#334155", backgroundColor: category === item ? "#082f49" : "#111827", paddingHorizontal: 10, paddingVertical: 7 }}>
            <Text style={{ color: category === item ? "#e0f2fe" : "#94a3b8", fontSize: 10, fontWeight: "700" }}>{item}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? <ActivityIndicator color="#38bdf8" style={{ marginTop: 18 }} /> : null}
      {!!error && <Text accessibilityRole="alert" style={{ color: "#fda4af", fontSize: 11, lineHeight: 16, marginTop: 10 }}>{error}</Text>}
      {!!message && <Text style={{ color: "#86efac", fontSize: 11, lineHeight: 16, marginTop: 10 }}>{message}</Text>}
      {!loading && !error && visibleDrills.length === 0 && <Text style={{ color: "#94a3b8", fontSize: 11, marginTop: 12 }}>No hay drills en esta categoría.</Text>}

      {!loading && visibleDrills.map((drill) => {
        const expanded = expandedDrillId === drill.id;
        const completed = completedToday.includes(drill.id);
        return (
          <View key={drill.id} style={{ borderTopWidth: 1, borderTopColor: "#1e293b", marginTop: 12, paddingTop: 12 }}>
            <TouchableOpacity onPress={() => setExpandedDrillId(expanded ? "" : drill.id)} accessibilityRole="button" accessibilityLabel={`${expanded ? "Ocultar" : "Ver"} ${drill.title}`}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ flex: 1, color: "#f8fafc", fontSize: 12, fontWeight: "800" }}>{drill.title}</Text>
                <Text style={{ color: "#7dd3fc", fontSize: 10, fontWeight: "700" }}>{drill.durationMinutes} min</Text>
              </View>
              <Text style={{ color: "#64748b", fontSize: 10, marginTop: 4 }}>{drill.category} · {drill.level}</Text>
            </TouchableOpacity>
            {expanded && (
              <View style={{ backgroundColor: "#080d17", borderRadius: 10, padding: 10, marginTop: 8 }}>
                <Text style={{ color: "#7dd3fc", fontSize: 10, fontWeight: "800" }}>OBJETIVO</Text>
                <Text style={{ color: "#cbd5e1", fontSize: 11, lineHeight: 16, marginTop: 3 }}>{drill.objective}</Text>
                <Text style={{ color: "#7dd3fc", fontSize: 10, fontWeight: "800", marginTop: 9 }}>DESARROLLO</Text>
                <Text style={{ color: "#cbd5e1", fontSize: 11, lineHeight: 17, marginTop: 3 }}>{drill.instructions}</Text>
                <Text style={{ color: "#94a3b8", fontSize: 10, lineHeight: 15, marginTop: 8 }}>Material: {drill.equipment}</Text>
                {!!drill.coachingCues.length && <Text style={{ color: "#94a3b8", fontSize: 10, lineHeight: 15, marginTop: 4 }}>Claves: {drill.coachingCues.join(" · ")}</Text>}
                <TouchableOpacity
                  disabled={completed || savingId === drill.id}
                  onPress={() => void complete(drill)}
                  style={{ backgroundColor: completed ? "#123024" : "#0369a1", borderRadius: 9, alignItems: "center", padding: 10, marginTop: 10, opacity: savingId === drill.id ? 0.6 : 1 }}
                >
                  {savingId === drill.id ? <ActivityIndicator color="#fff" /> : <Text style={{ color: completed ? "#86efac" : "#fff", fontSize: 11, fontWeight: "800" }}>
                    {completed ? "Completado hoy" : gamificationEnabled ? `Marcar completado · +${xpPerDrill} XP` : "Marcar completado"}
                  </Text>}
                </TouchableOpacity>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { fetchApi } from "./api";

type Session = {
  number: number;
  week: number;
  title: string;
  objective: string;
  durationMinutes: number;
  equipment: string;
  groupSize: string;
  warmup: { durationMinutes: number; instructions: string };
  mainBlocks: Array<{ title: string; durationMinutes: number; instructions: string }>;
  cooldown: { durationMinutes: number; instructions: string };
  easierOption: string;
  harderOption: string;
  coachFocus: string;
};

type TrainingBlock = {
  id: string;
  categoryLabel: string;
  title: string;
  subtitle: string;
  description: string;
  target: string;
  safetyNote: string;
  sessions: Session[];
};

export default function PhysicalBlockCatalog() {
  const [blocks, setBlocks] = useState<TrainingBlock[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedSession, setExpandedSession] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const block = blocks.find((item) => item.id === selectedId);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchApi("store/catalog");
      if (!Array.isArray(result.data?.trainingBlocks)) throw new Error("El catálogo recibido no es válido.");
      setBlocks(result.data.trainingBlocks);
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo cargar el catálogo de entrenamientos.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const detail = (title: string, text: string, color = "#7dd3fc") => (
    <View style={{ backgroundColor: "#080d17", borderRadius: 9, padding: 9, marginTop: 7 }}>
      <Text style={{ color, fontSize: 10, fontWeight: "800" }}>{title}</Text>
      <Text style={{ color: "#cbd5e1", fontSize: 10, lineHeight: 15, marginTop: 3 }}>{text}</Text>
    </View>
  );

  return (
    <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: "#1e293b", paddingTop: 12 }}>
      {loading && <ActivityIndicator color="#38bdf8" />}
      {!!error && (
        <View>
          <Text accessibilityRole="alert" style={{ color: "#fda4af", fontSize: 11, lineHeight: 16 }}>{error}</Text>
          <TouchableOpacity onPress={() => void load()} style={{ alignSelf: "flex-start", paddingVertical: 8 }}>
            <Text style={{ color: "#7dd3fc", fontSize: 11, fontWeight: "800" }}>Reintentar</Text>
          </TouchableOpacity>
        </View>
      )}
      {!loading && !error && blocks.length === 0 && <Text style={{ color: "#94a3b8", fontSize: 11 }}>Aún no hay bloques para revisión.</Text>}
      {!loading && !error && blocks.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginBottom: 12 }}>
          {blocks.map((item) => (
            <TouchableOpacity key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === selectedId }}
              onPress={() => { setSelectedId(item.id); setExpandedSession(null); }}
              style={{ borderWidth: 1, borderColor: item.id === selectedId ? "#38bdf8" : "#334155", backgroundColor: item.id === selectedId ? "#082f49" : "#111827", borderRadius: 9, padding: 9 }}>
              <Text style={{ color: "#e2e8f0", fontSize: 10, fontWeight: "800" }}>{item.categoryLabel} · {item.sessions.length} sesiones</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {!loading && !error && blocks.length > 0 && !block && <Text style={{ color: "#94a3b8", fontSize: 10 }}>Selecciona una categoría para revisar sus sesiones.</Text>}
      {block && (
        <View>
          <Text style={{ color: "#f8fafc", fontSize: 14, fontWeight: "900" }}>{block.title}</Text>
          <Text style={{ color: "#7dd3fc", fontSize: 10, fontWeight: "700", marginTop: 3 }}>{block.subtitle}</Text>
          <Text style={{ color: "#cbd5e1", fontSize: 10, lineHeight: 15, marginTop: 8 }}>{block.description}</Text>
          {detail("OBJETIVO DEL BLOQUE", block.target, "#86efac")}
          {detail("USO RESPONSABLE", block.safetyNote, "#fcd34d")}
          <Text style={{ color: "#f8fafc", fontSize: 11, fontWeight: "800", marginTop: 13, marginBottom: 4 }}>{block.sessions.length} SESIONES · PARA REVISIÓN</Text>
          {block.sessions.map((session) => {
            const expanded = expandedSession === session.number;
            const mainMinutes = session.mainBlocks.reduce((sum, item) => sum + item.durationMinutes, 0);
            return (
              <View key={session.number} style={{ borderTopWidth: 1, borderTopColor: "#1e293b", paddingVertical: 9 }}>
                <TouchableOpacity
                  onPress={() => setExpandedSession(expanded ? null : session.number)}
                  accessibilityRole="button"
                  accessibilityLabel={`${expanded ? "Ocultar" : "Ver"} sesión ${session.number}: ${session.title}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <View style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: "#082f49", alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ color: "#bae6fd", fontSize: 10, fontWeight: "900" }}>{String(session.number).padStart(2, "0")}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: "#f1f5f9", fontSize: 11, fontWeight: "800" }}>{session.title}</Text>
                    <Text style={{ color: "#94a3b8", fontSize: 9, lineHeight: 14, marginTop: 2 }}>Semana {session.week} · {session.durationMinutes} min · {session.objective}</Text>
                  </View>
                  <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={16} color="#64748b" />
                </TouchableOpacity>
                {expanded && (
                  <View style={{ marginTop: 6 }}>
                    <Text style={{ color: "#94a3b8", fontSize: 9, lineHeight: 14 }}>Material: {session.equipment} · Grupo: {session.groupSize}</Text>
                    {detail(`CALENTAMIENTO · ${session.warmup.durationMinutes} MIN`, session.warmup.instructions)}
                    {session.mainBlocks.map((part) => detail(`${part.title.toUpperCase()} · ${part.durationMinutes} MIN`, part.instructions))}
                    <Text style={{ color: "#64748b", fontSize: 9, marginTop: 4 }}>Parte principal total: {mainMinutes} min</Text>
                    {detail(`VUELTA A LA CALMA · ${session.cooldown.durationMinutes} MIN`, session.cooldown.instructions)}
                    {detail("MÁS FÁCIL", session.easierOption, "#cbd5e1")}
                    {detail("PROGRESIÓN", session.harderOption, "#cbd5e1")}
                    {detail("QUÉ OBSERVAR", session.coachFocus, "#cbd5e1")}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

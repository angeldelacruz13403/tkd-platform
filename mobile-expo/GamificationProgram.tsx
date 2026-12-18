import GamificationBatch from "./GamificationBatch";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { fetchApi } from "./api";
import { GamificationChild, GamificationProgramData, gamificationPath, guardianToken } from "./gamification-program";

export default function GamificationProgram({ athleteId = "", clubId = "", onProfile }: { athleteId?: string; clubId?: string; onProfile?: (id: string) => void }) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [children, setChildren] = useState<GamificationChild[]>([]);
  const [childId, setChildId] = useState("");
  const [data, setData] = useState<GamificationProgramData | null>(null);
  const [error, setError] = useState(""); const [status, setStatus] = useState(""); const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState(""); const [content, setContent] = useState(""); const [published, setPublished] = useState(false);
  const [reward,setReward]=useState(""); const [tab,setTab]=useState("");
  const [token,setToken]=useState(""); const [confirmed,setConfirmed]=useState(false);
  const generation = useRef(0);
  const target = childId || athleteId;
  const family = useCallback(async () => { const result = await fetchApi("gamification/family"); setChildren(result.children || []); }, []);
  const load = useCallback(async (refresh = false) => {
    const current = ++generation.current;
    if (!refresh) setData(null);
    setError("");
    try {
      const result = await fetchApi(gamificationPath(month, target, clubId));
      if (current !== generation.current) return;
      setData(result); setTitle(result.story.title); setContent(result.story.content); setPublished(result.story.enabled); setReward(result.reward);
    } catch (value) { if (current === generation.current) setError(value instanceof Error ? value.message : "No se pudo cargar la gamificación."); }
  }, [month, target, clubId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void family().catch((value) => setError(value.message)); }, [family]);
  useEffect(() => { setChildId(""); }, [athleteId]);
  const post = async (body: Record<string, unknown>, path = "gamification/program") => fetchApi(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const act = async (body: Record<string, unknown>) => {
    setBusy(true); setError(""); setStatus("");
    try {
      const result = await post({ ...body, athleteId: data?.athlete?.id || target, clubId: data?.clubId || clubId });
      setStatus(body.action === "move-points" ? `Movimiento guardado. Avisos en la aplicación: ${result.data.messageCount}.` : "Cambios guardados.");
      await load(true); return true;
    } catch (value) { setError(value instanceof Error ? value.message : "No se pudo guardar."); return false; }
    finally { setBusy(false); }
  };
  const enable = async (id: string) => {
    setBusy(true); setError("");
    try { await post({action:"set-enabled",athleteId:id,enabled:true},"gamification"); await load(); setStatus("Gamificación activada. Selecciona la clase para añadir puntos."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo activar la gamificación."); }
    finally { setBusy(false); }
  };
  const link = async () => {
    setBusy(true); setError("");
    try { const result = await post({ token: guardianToken(token), confirmConsent: confirmed }, "gamification/family"); await family(); setChildId(result.data.athleteId); setToken(""); setConfirmed(false); setStatus("Vínculo familiar verificado."); }
    catch (value) { setError(value instanceof Error ? value.message : "No se pudo verificar el vínculo."); }
    finally { setBusy(false); }
  };
  const field = (label: string, value: string, change: (text: string) => void, max = 2000, multiline = false) => <View><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={change} maxLength={max} multiline={multiline} style={s.input} placeholderTextColor="#64748b" /></View>;
  const toggle = (label: string, value: boolean, change: (value: boolean) => void) => <View style={s.row}><Switch accessibilityLabel={label} value={value} onValueChange={change} /><Text style={[s.label, { flex: 1 }]}>{label}</Text></View>;
  const btn = (label: string, action: () => void, disabled = false) => <TouchableOpacity accessibilityRole="button" disabled={busy || disabled} onPress={action} style={[s.button, (busy || disabled) && { opacity: 0.4 }]}><Text style={s.buttonText}>{label}</Text></TouchableOpacity>;
  const current = month === new Date().toISOString().slice(0, 7);
  return <View style={s.container}>
    <Text style={s.title}>Gamificación</Text>
    <Text style={s.label}>Mes natural UTC. Puntos manuales separados de XP; historial conservado. Empates comparten posición y premio entregado por el club.</Text>
    {field("Mes (AAAA-MM)", month, setMonth, 7)}{btn("Actualizar", () => void load())}
    {!!children.length && <View style={s.card}><Text style={s.title}>Mi familia</Text>{btn("Mi perfil / alumno del club", () => setChildId(""))}{children.map((child) => <View key={child.athleteId}>{btn(child.name, () => setChildId(child.athleteId))}</View>)}</View>}
    {busy && <ActivityIndicator color="#38bdf8" />}{!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}{!!status && <Text style={s.success}>{status}</Text>}
    {data && <>
      <View style={s.row}>{([['points', 'Puntos / clasificaciones']] as const).map(([key, label]) => <TouchableOpacity key={key} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: tab === key }} onPress={() => setTab(previous => previous === key ? '' : key)} style={[s.button, { flex: 1, minHeight: 48, backgroundColor: tab === key ? '#0369a1' : '#080c14', borderWidth: 1, borderColor: tab === key ? '#38bdf8' : '#334155' }]}><Text style={s.buttonText}>{label} {tab === key ? '−' : '+'}</Text></TouchableOpacity>)}</View>
      {tab === "story" && <>
        {data.canContractStory && toggle("Contratación de historia (ADMIN)",data.story.contracted,value=>void act({action:"set-story-contract",contracted:value}))}
        {!data.story.contracted && <Text style={s.label}>El modo historia no está contratado para este club.</Text>}
      </>}
      {tab === "story" && data.story.contracted && <>

      <View style={s.card}><Text style={s.title}>Modo historia · {data.athlete?.name || "Club"}</Text><Text style={s.label}>{data.story.enabled ? `${data.story.title}\n${data.story.content}` : "El staff todavía no ha publicado la historia del club."}</Text><Text style={s.label}>Contenido editable; sin juego ni mecánicas automáticas todavía.</Text>
        {data.canManage && <>{field("Título de la historia", title, setTitle, 120)}{field("Contenido de la historia", content, setContent, 20000, true)}{toggle("Publicar para niños y tutores vinculados", published, setPublished)}{btn("Guardar historia", () => void act({ action: "save-story", title, content, enabled: published }))}</>}
      </View>
      </>}
      {data.canManage && <View key={`points:${data.clubId}:${month}`} style={{ display: tab === "points" ? "flex" : "none" }}><GamificationBatch key={`${data.clubId}:${month}`} participants={data.participants||[]} groups={data.groups} onProfile={onProfile} onEnable={enable} disabled={busy||!current} submit={(movements,requestId)=>act({action:"batch-points",month,movements,requestId})}/></View>}
      {tab === "points" && <>
      {data.canConfigureGroups && <View style={s.card}><Text style={s.title}>Participación por clases</Text><Text style={s.label}>Basta una clase activa habilitada, activación individual y consentimiento vigente.</Text>{data.groups.map(group=><View key={group.id}>{toggle(group.name+(group.active?"":" (inactiva)"),group.enabled,value=>void act({action:"set-group-enabled",classId:group.id,enabled:value}))}</View>)}</View>}
      <View style={s.card}><Text style={s.title}>Ranking · {month}</Text><Text style={s.reward}>Recompensa: {data.reward || "Pendiente de configurar por el club"}</Text>
        {data.canManage && <>{field("Recompensa del mes", reward, setReward, 2000, true)}{btn("Guardar recompensa del mes", () => void act({ action: "save-reward", month, reward }), month < new Date().toISOString().slice(0, 7))}</>}
        {data.ranking.map((row, i) => <Text key={row.athleteId || i} style={row.own ? s.reward : s.label}>#{row.rank} · {row.label}{row.own ? " (tú / tu hijo)" : ""} · {row.points} puntos</Text>)}{!data.ranking.length && <Text style={s.label}>No hay participantes activos con consentimiento vigente.</Text>}
      </View>
      {data.canManage && data.athlete && <View style={s.card}>
        <Text style={s.title}>Tutores verificados</Text>{data.guardianLinks.map((item) => <View key={item.id}><Text style={s.label}>{item.athlete_guardian_consents.guardian_name}</Text>{btn("Revocar acceso", () => void act({ action: "revoke-guardian", linkId: item.id }))}</View>)}{!data.guardianLinks.length && <Text style={s.label}>Ninguno. El tutor debe verificar el vínculo con su cuenta y enlace de consentimiento.</Text>}
      </View>}
      {data.family && <View style={s.card}><Text style={s.title}>Mensajes para la familia</Text>{data.messages.map((item) => <View key={item.id}><Text style={s.label}>{new Date(item.created_at).toLocaleString("es-ES")} · {item.points_lost} puntos perdidos · {item.reason}</Text>{!item.read_at && btn("Marcar leído", () => void act({ action: "read-message", messageId: item.id }))}</View>)}{!data.messages.length && <Text style={s.label}>Sin mensajes este mes.</Text>}</View>}
      <View style={s.card}><Text style={s.title}>Historial del alumno · {month}</Text>{data.ledger.map((item) => <Text key={item.id} style={s.label}>{new Date(item.created_at).toLocaleString("es-ES")} · {item.points > 0 ? "+" : ""}{item.points} · {item.reason || "Sin motivo (concesión)"}</Text>)}{!data.ledger.length && <Text style={s.label}>Sin movimientos.</Text>}<Text style={s.label}>Hasta 200 movimientos recientes; el libro mayor conserva todos.</Text></View>
      </>}
    </>}
    <View style={s.card}><Text style={s.title}>Vincular mi cuenta como tutor</Text><Text style={s.label}>Tu email debe coincidir con el del tutor y necesitas el enlace entregado por el club. No se añade ningún rol nuevo.</Text>{field("Enlace o token de consentimiento", token, setToken, 1000)}{toggle("Confirmo consentimiento y acceso de mi cuenta como tutor durante su vigencia", confirmed, setConfirmed)}{btn("Verificar vínculo familiar", () => void link(), !confirmed)}</View>
  </View>;
}
const s = StyleSheet.create({ container: { gap: 12 }, card: { backgroundColor: "#080c14", borderColor: "#1e293b", borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 }, title: { fontSize: 18, fontWeight: "700", color: "#38bdf8" }, label: { color: "#cbd5e1", lineHeight: 21 }, input: { backgroundColor: "#06090f", borderColor: "#334155", borderWidth: 1, borderRadius: 8, padding: 12, color: "#fff", minHeight: 44 }, row: { flexDirection: "row", alignItems: "center", gap: 8 }, button: { backgroundColor: "#0369a1", borderRadius: 8, padding: 12 }, buttonText: { color: "#fff", fontWeight: "600" }, error: { color: "#f87171" }, success: { color: "#86efac" }, reward: { color: "#fde68a", lineHeight: 22 } });

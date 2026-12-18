import React, {useRef, useState} from "react";
import {Image, Modal, ScrollView, Text, TextInput, TouchableOpacity, View, Switch} from "react-native";
import {gamificationRequestId} from "./gamification-program";
import CloseButton from "./CloseButton";

type Action = {athleteId: string; points: number; reason: string; notifyGuardians: boolean};
type Child = {id: string; name: string; photoUrl?: string | null; eligible?: boolean; blockedReason?: string; canEnable?: boolean};
type PointClass = {id: string; name: string; active: boolean; athleteIds: string[]};
type Panel = "classes" | "points" | "summary" | null;

export default function GamificationBatch({participants, groups, disabled, submit, onProfile, onEnable}: {participants: Child[]; groups: PointClass[]; disabled: boolean; onProfile?: (id: string) => void; onEnable?: (id: string) => Promise<void>; submit: (actions: Action[], id: string) => Promise<boolean>}) {
  const [classId, setClassId] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [child, setChild] = useState<Child | null>(null);
  const [actions, setActions] = useState<Action[]>([]);
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(false);
  const [grid, setGrid] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef<string | null>(null);
  const submitting = useRef(false);
  const queued = useRef<Action[]>([]);
  const group = groups.find(item => item.id === classId);
  const pupils = participants.filter(p => group?.athleteIds.includes(p.id));
  const locked = disabled || saving;
  const text = {color: "#cbd5e1"};
  const btn = (label: string, action: () => void, off = false, negative = false) => <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} disabled={locked || off} onPress={action} style={{padding: 12, minHeight: 44, backgroundColor: negative ? "#881337" : "#075985", borderRadius: 8, margin: 3, opacity: locked || off ? 0.4 : 1}}><Text style={text}>{label}</Text></TouchableOpacity>;
  const photo = (p: Child) => p.photoUrl ? <Image accessibilityLabel={`Foto de ${p.name}`} source={{uri: p.photoUrl}} style={{width: 80, height: 80, borderRadius: 40}}/> : <View accessibilityLabel={`Sin foto de ${p.name}`} style={{width: 80, height: 80, borderRadius: 40, backgroundColor: "#1e293b", justifyContent: "center", alignItems: "center"}}><Text style={{...text, fontSize: 32}}>{p.name.slice(0, 1)}</Text></View>;
  const totals = (own: Action[]) => ({added: own.reduce((s, a) => s + Math.max(a.points, 0), 0), removed: own.reduce((s, a) => s + Math.max(-a.points, 0), 0)});
  const total = totals(actions);
  const pupilTotal = totals(actions.filter(a => a.athleteId === child?.id));
  const close = () => { if (!submitting.current) setPanel(null); };
  const add = (points: number) => {
    if (!child || locked || submitting.current) return;
    if (points<0&&!reason.trim()) { setError("El motivo es obligatorio al restar."); return; }
    const ids = [...new Set([...selected, child.id])].filter(id => pupils.some(p => p.id === id && p.eligible !== false));
    if (!ids.length) { setError("Selecciona un alumno habilitado de la clase."); return; }
    if (queued.current.length + ids.length > 200) { setError("Máximo 200 acciones por lote."); return; }
    queued.current = [...queued.current, ...ids.map(athleteId => ({athleteId, points, reason: reason.trim(), notifyGuardians: points < 0 && notify}))];
    setActions(queued.current);
    pending.current = null;
    setError("");
  };
  const confirm = async () => {
    if (locked || submitting.current || !actions.length) return;
    submitting.current = true;
    setSaving(true); setError("");
    if (!pending.current) pending.current = gamificationRequestId();
    try {
      if (!await submit(actions, pending.current)) throw new Error("batch-failed");
      queued.current = []; setActions([]); pending.current = null; setPanel(null); setChild(null); setSelected([]); setReason(""); setNotify(false);
    } catch {
      setError("No se guardó el lote. Revisa el error y vuelve a intentar con el mismo identificador.");
    } finally { submitting.current = false; setSaving(false); }
  };
  return <View style={{gap: 10}}>
    <Text style={{...text, fontSize: 20}}>Añadir / quitar puntos</Text>
    <Text style={text}>Clase</Text>{btn(group?.name || "Selecciona una clase", () => setPanel("classes"))}
    {btn(grid ? "Ver lista" : "Ver cuadrícula", () => setGrid(!grid))}
    <Text style={text}>Puntos internos de clase: no requieren consentimiento ni activar el perfil de logros. El club debe habilitar la clase.</Text>
    <Text style={text}>Selecciona varios niños y pulsa una foto. Cada acción: ±1 a 10. Acumula antes de confirmar.</Text>
    <View style={{flexDirection: grid ? "row" : "column", flexWrap: "wrap"}}>{pupils.map(p => <View key={p.id} style={{width: grid ? "50%" : "100%", padding: 8}}>
      <View style={{flexDirection: "row", alignItems: "center"}}><Switch accessibilityLabel={`Seleccionar ${p.name}`} disabled={locked || p.eligible === false} value={selected.includes(p.id)} onValueChange={() => setSelected(previous => previous.includes(p.id) ? previous.filter(id => id !== p.id) : [...previous, p.id])}/><Text style={{...text, flex: 1}}>{p.name}</Text></View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Puntos para ${p.name}`} disabled={locked || p.eligible === false} onPress={() => {setChild(p); setError(""); setPanel("points");}} style={{alignItems: "center", padding: 8}}>{photo(p)}<Text style={text}>{p.name}</Text></TouchableOpacity>
      {p.eligible === false && <Text style={text}>{p.blockedReason || "Puntos no disponibles: revisa activación y consentimiento."}</Text>}
      {p.canEnable && onEnable && btn(`Activar gamificación de ${p.name}`, () => void onEnable(p.id), actions.length > 0)}
      {onProfile && btn(`Logros y consentimiento de ${p.name}`, () => onProfile(p.id), actions.length > 0)}
    </View>)}</View>
    {!group && <Text style={text}>Selecciona una clase para ver sus alumnos.</Text>}
    {group && !pupils.length && <Text style={text}>Esta clase no tiene alumnos.</Text>}
    <Text style={text}>{actions.length} acciones · Se sumarán {total.added} y se restarán {total.removed} puntos.</Text>
    {btn("Revisar resumen", () => setPanel("summary"), !actions.length)}
    {actions.length > 0 && btn("Vaciar lote", () => {queued.current = []; setActions([]); pending.current = null; setError("");})}
    {/* Un único contenedor nativo: cambiar de paso no presenta otro Modal sobre el anterior. */}
    <Modal visible={panel !== null} transparent animationType="none" onRequestClose={close}>
      <View style={{flex: 1, justifyContent: "center", backgroundColor: "#000d", padding: 16}}>
        <View accessibilityViewIsModal style={{maxHeight: "90%", backgroundColor: "#080c14", borderRadius: 12, padding: 16}}>
          <CloseButton onPress={close} disabled={saving}/>
          <ScrollView key={panel} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {panel === "classes" && <><Text style={{...text, fontSize: 20}}>Seleccionar clase</Text>{groups.map(item => <View key={item.id}>{btn(item.name + (item.active ? "" : " (inactiva)"), () => {setClassId(item.id); setSelected([]); setChild(null); setError(""); setPanel(null);})}</View>)}{!groups.length && <Text style={text}>No hay clases disponibles.</Text>}</>}
            {panel === "points" && child && <>
              {photo(child)}<Text style={text}>{child.name}{selected.length ? ` y selección (${new Set([...selected, child.id]).size} niños)` : ""}</Text>
              <View accessibilityLiveRegion="polite"><Text style={text}>Pendiente para {child.name}: +{pupilTotal.added} / −{pupilTotal.removed}</Text><Text style={text}>Lote pendiente: se sumarán {total.added} y se restarán {total.removed} puntos.</Text><Text style={text}>No se guardará nada hasta confirmar el lote.</Text></View>
              {btn("Revisar y confirmar", () => setPanel("summary"), !actions.length)}
              {btn("Seguir con otros alumnos", close)}
              <Text style={text}>Motivo obligatorio en pérdidas</Text><TextInput accessibilityLabel="Motivo de los puntos" editable={!locked} maxLength={1000} value={reason} onChangeText={setReason} multiline style={{color: "white", borderColor: "#334155", borderWidth: 1, padding: 12}}/>
              <Text style={text}>Avisar privadamente a tutores vinculados al restar</Text><Switch accessibilityLabel="Avisar a tutores" disabled={locked} value={notify} onValueChange={setNotify}/>
              {!!error && <Text accessibilityRole="alert" style={{color: "#fb7185"}}>{error}</Text>}
              <View style={{flexDirection: "row", flexWrap: "wrap"}}>{[1, -1].flatMap(sign => Array.from({length:10}, (_, i) => (i + 1) * sign)).map(n => <View key={n} style={{width: "20%"}}>{btn(n > 0 ? `+${n}` : `−${-n}`, () => add(n), false, n < 0)}</View>)}</View>
            </>}
            {panel === "summary" && <>
              <Text style={{...text, fontSize: 20}}>Resumen antes de confirmar</Text>
              {[...new Set(actions.map(a => a.athleteId))].map(id => {const own = actions.filter(a => a.athleteId === id); const t = totals(own); return <View key={id}><Text style={text}>{participants.find(p => p.id === id)?.name}: +{t.added} / −{t.removed} · {own.length} acciones</Text>{own.filter(a => a.points < 0).map((a, i) => <Text key={i} style={text}>{a.points}: {a.reason}{a.notifyGuardians ? " · Aviso privado" : ""}</Text>)}</View>;})}
              <Text style={text}>Se sumarán {total.added} y se restarán {total.removed} puntos. Todo el lote se guarda o no se guarda nada.</Text>
              {!!error && <Text accessibilityRole="alert" style={{color: "#fb7185"}}>{error}</Text>}
              {btn(saving ? "Guardando…" : "Confirmar lote", () => void confirm())}
            </>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
}
import CloseButton from './CloseButton';
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { fetchApi } from "./api";

type Target = { id: string; fullName: string };

export default function AthletePasswordDialog({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [credentials, setCredentials] = useState<{ username: string; password: string } | null>(null);

  useEffect(() => { setPassword(""); setConfirmation(""); setError(""); setCredentials(null); }, [target?.id]);

  const save = async (random: boolean) => {
    if (!target || busy) return;
    if (!random && (password.length < 8 || password.length > 128 || password !== password.trim())) {
      setError("La contraseña debe tener entre 8 y 128 caracteres, sin espacios al principio ni al final.");
      return;
    }
    if (!random && password !== confirmation) { setError("Las contraseñas no coinciden."); return; }
    setError("");
    setBusy(true);
    try {
      const result = await fetchApi("athletes/generate-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ athleteId: target.id, ...(random ? {} : { password }) }),
      });
      if (!result.credentials?.username || !result.credentials?.password) throw new Error("El servidor no devolvió las credenciales actualizadas.");
      setCredentials({ username: result.credentials.username, password: result.credentials.password });
      setPassword(""); setConfirmation("");
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo actualizar la contraseña.");
    } finally { setBusy(false); }
  };

  return (
    <Modal visible={Boolean(target)} transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.8)", justifyContent: "center", padding: 18 }}>
        <View accessibilityViewIsModal style={{ backgroundColor: "#0b1423", borderColor: "#31516d", borderWidth: 1, borderRadius: 16, padding: 18, maxHeight: "90%" }}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text accessibilityRole="header" style={{ color: "white", fontWeight: "800", fontSize: 18 }}>Cambiar contraseña</Text><CloseButton onPress={onClose} disabled={busy} /></View>
            <Text style={{ color: "#cbd5e1", marginTop: 8 }}>{target?.fullName} · La contraseña anterior dejará de funcionar.</Text>
            {credentials ? <View style={{ marginTop: 16 }}>
              <Text style={{ color: "#cbd5e1" }}>Usuario: {credentials.username}</Text>
              <Text selectable style={{ color: "#7dd3fc", marginTop: 8 }}>Contraseña: {credentials.password}</Text>
              <Text style={{ color: "#94a3b8", marginTop: 8 }}>Comunica las credenciales de forma segura al deportista.</Text>
            </View> : <>
              <Text style={{ color: "#94a3b8", fontSize: 12, marginTop: 12 }}>Entre 8 y 128 caracteres, sin espacios al principio ni al final.</Text>
              <TextInput accessibilityLabel="Nueva contraseña" placeholder="Nueva contraseña" placeholderTextColor="#64748b" secureTextEntry autoCapitalize="none" autoCorrect={false} value={password} onChangeText={setPassword} maxLength={128} style={{ color: "white", backgroundColor: "#102238", borderRadius: 10, padding: 12, marginTop: 12 }} />
              <TextInput accessibilityLabel="Confirmar contraseña" placeholder="Confirmar contraseña" placeholderTextColor="#64748b" secureTextEntry autoCapitalize="none" autoCorrect={false} value={confirmation} onChangeText={setConfirmation} maxLength={128} style={{ color: "white", backgroundColor: "#102238", borderRadius: 10, padding: 12, marginTop: 10 }} />
              {!!error && <Text accessibilityRole="alert" style={{ color: "#fda4af", marginTop: 10 }}>{error}</Text>}
              <TouchableOpacity disabled={busy} onPress={() => void save(false)} style={{ backgroundColor: "#0284c7", borderRadius: 10, padding: 12, alignItems: "center", marginTop: 12 }}>
                {busy ? <ActivityIndicator color="white" /> : <Text style={{ color: "white", fontWeight: "700" }}>Guardar contraseña</Text>}
              </TouchableOpacity>
              <TouchableOpacity disabled={busy} onPress={() => Alert.alert("Generar contraseña", "La contraseña anterior dejará de funcionar. ¿Continuar?", [{ text: "Cancelar", style: "cancel" }, { text: "Generar", onPress: () => void save(true) }])} style={{ padding: 12, alignItems: "center" }}><Text style={{ color: "#7dd3fc" }}>Generar aleatoria</Text></TouchableOpacity>
            </>}

          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

import CloseButton from './CloseButton';
import React, { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { fetchOwnAthleteProfile, saveOwnAthleteProfile } from "./api";

const CATEGORIES_M = ["SENIOR_M_58", "SENIOR_M_68", "SENIOR_M_80", "SENIOR_M_87P", "JUNIOR_M_55", "JUNIOR_M_63", "CADET_M_45"];
const CATEGORIES_F = ["SENIOR_F_49", "SENIOR_F_57", "SENIOR_F_67", "SENIOR_F_67P", "JUNIOR_F_49", "JUNIOR_F_55", "CADET_F_41"];
const BELTS = ["Cinturón Blanco", "Cinturón Amarillo", "Cinturón Verde", "Cinturón Azul", "Cinturón Rojo", "Cinturón Rojo-Negro", "Cinturón Negro 1º Dan", "Cinturón Negro 2º Dan", "Cinturón Negro 3º Dan"];

const input = { backgroundColor: "#0d1625", borderColor: "#1e293b", borderWidth: 1, borderRadius: 10, color: "white", paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 } as const;
const label = { color: "#94a3b8", fontSize: 12, fontWeight: "700", marginTop: 14, marginBottom: 6 } as const;

function Pills({ options, value, onChange, format }: { options: string[]; value: string; onChange: (value: string) => void; format?: (value: string) => string }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {options.map((option) => (
        <TouchableOpacity
          key={option}
          onPress={() => onChange(option)}
          accessibilityRole="button"
          style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: value === option ? "#38bdf8" : "#1e293b", backgroundColor: value === option ? "#0c4a6e" : "#0d1625" }}
        >
          <Text style={{ color: value === option ? "#e0f2fe" : "#94a3b8", fontSize: 12, fontWeight: "700" }}>{format ? format(option) : option}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function ProfileCompletionModal({ visible, onDone, onSkip }: { visible: boolean; onDone: () => void; onSkip: () => void }) {
  const [gender, setGender] = useState<"M" | "F">("M");
  const [category, setCategory] = useState("SENIOR_M_68");
  const [belt, setBelt] = useState(BELTS[0]);
  const [weight, setWeight] = useState("");
  const [height, setHeight] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [clubId, setClubId] = useState("");
  const [declaredClubName, setDeclaredClubName] = useState("");
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true); setError(""); setProfileLoaded(false);
    fetchOwnAthleteProfile().then((own) => {
      if (!active) return;
      setGender(own.gender === "F" ? "F" : "M");
      setCategory(own.category || "SENIOR_M_68");
      setBelt(own.beltRank || BELTS[0]);
      setWeight(own.weightKg > 0 ? String(own.weightKg) : "");
      setHeight(own.heightCm > 0 ? String(own.heightCm) : "");
      setClubId(own.clubId); setDeclaredClubName(own.declaredClubName || "");
      setProfileLoaded(true);
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "No se pudo cargar tu ficha."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [visible, loadAttempt]);

  const chooseGender = (value: "M" | "F") => {
    setGender(value);
    setCategory(value === "F" ? "SENIOR_F_57" : "SENIOR_M_68");
  };

  const save = async () => {
    if (!profileLoaded) {
      setError("Carga tu ficha antes de guardar para conservar tus datos.");
      return;
    }
    const weightKg = Number(weight.replace(",", "."));
    const heightCm = Number(height.replace(",", "."));
    if (!weightKg || !heightCm) {
      setError("Indica tu peso y tu altura.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await saveOwnAthleteProfile({
        gender,
        category,
        beltRank: belt,
        weightKg,
        heightCm,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        ...(!clubId ? { declaredClubName: declaredClubName.trim() } : {}),
      });
      onDone();
    } catch (e: any) {
      setError(e?.message || "No se pudo guardar tu ficha.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onSkip}>
      <View style={{ flex: 1, justifyContent: "center", backgroundColor: "rgba(0,0,0,0.8)", padding: 16 }}>
        <SafeAreaView style={{ maxHeight: "92%" }}>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
            <View style={{ backgroundColor: "#0b1423", borderRadius: 18, borderWidth: 1, borderColor: "#1e293b", padding: 18 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text accessibilityRole="header" style={{ color: "white", fontSize: 18, fontWeight: "800" }}>Completa tu ficha</Text><CloseButton onPress={onSkip} disabled={saving} /></View>
              <Text style={{ color: "#94a3b8", marginTop: 6, lineHeight: 19 }}>Estos datos personalizan tus zonas de pulsaciones y tu categoría. Solo te llevará un minuto.</Text>
              <ScrollView style={{ marginTop: 4 }} keyboardShouldPersistTaps="handled">
                <Text style={label}>Sexo</Text>
                <Pills options={["M", "F"]} value={gender} onChange={(value) => chooseGender(value as "M" | "F")} format={(value) => (value === "M" ? "Masculino" : "Femenino")} />
                <Text style={label}>Categoría de peso</Text>
                <Pills options={gender === "F" ? CATEGORIES_F : CATEGORIES_M} value={category} onChange={setCategory} format={(value) => value.replace("SENIOR_", "Sénior ").replace("JUNIOR_", "Junior ").replace("CADET_", "Cadete ").replace("_M_", "").replace("_F_", "").replace("P", "+")} />
                <Text style={label}>Cinturón</Text>
                <Pills options={BELTS} value={belt} onChange={setBelt} format={(value) => value.replace("Cinturón ", "")} />
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={label}>Peso (kg)</Text>
                    <TextInput style={input} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="68" placeholderTextColor="#64748b" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={label}>Altura (cm)</Text>
                    <TextInput style={input} value={height} onChangeText={setHeight} keyboardType="numeric" placeholder="175" placeholderTextColor="#64748b" />
                  </View>
                </View>
                <Text style={label}>Email (opcional)</Text>
                <TextInput style={input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="tu@correo.com" placeholderTextColor="#64748b" />
                <Text style={label}>Teléfono (opcional)</Text>
                <TextInput style={input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+34 600 000 000" placeholderTextColor="#64748b" />
                {!clubId && <>
                  <Text style={label}>Club de procedencia (opcional)</Text>
                  <TextInput accessibilityLabel="Club de procedencia" maxLength={120} style={input} value={declaredClubName} onChangeText={setDeclaredClubName} placeholder="Nombre de tu club" placeholderTextColor="#64748b" />
                  <Text style={{ color: "#94a3b8", fontSize: 12, marginTop: 6 }}>Solo información para TKDCore. No te afilia a un club ni concede acceso a sus funciones.</Text>
                </>}
                {loading ? <ActivityIndicator color="#38bdf8" /> : null}
                {error ? <Text style={{ color: "#fca5a5", fontSize: 12, marginTop: 12 }}>{error}</Text> : null}
                {!loading && !profileLoaded && <TouchableOpacity onPress={() => setLoadAttempt((attempt) => attempt + 1)} accessibilityRole="button"><Text style={{ color: "#38bdf8", marginTop: 8 }}>Reintentar carga</Text></TouchableOpacity>}
                <TouchableOpacity onPress={save} disabled={saving || loading || !profileLoaded} accessibilityRole="button" style={{ marginTop: 18, backgroundColor: "#0284c7", borderRadius: 12, paddingVertical: 13, alignItems: "center" }}>
                  {saving ? <ActivityIndicator color="#fff" /> : <Text style={{ color: "white", fontWeight: "800" }}>Guardar mi ficha</Text>}
                </TouchableOpacity>

              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';

const ONBOARDING_KEY = 'tkdcore_onboarding_v1';
const PROFILE_KEY = 'tkdcore_profile_type'; // 'club' | 'solo'

type ProfileType = 'club' | 'solo' | null;

interface OnboardingStep {
  emoji: string;
  title: string;
  body: string;
}

const STEPS_CLUB: OnboardingStep[] = [
  {
    emoji: '🏫',
    title: 'Perfecto para tu club',
    body: 'Como entrenador o miembro de un club, puedes sincronizar Tabatas con toda la clase, recibir entrenamientos de tu maestro y seguir tus métricas en tiempo real.',
  },
  {
    emoji: '📡',
    title: 'Pulsómetro Bluetooth',
    body: 'Conecta tu pulsómetro BLE (Polar, Garmin, Coospo). Tus datos van en directo al panel de tu entrenador durante los entrenamientos.',
  },
  {
    emoji: '⏱️',
    title: 'Tabata sincronizado',
    body: 'Cuando tu entrenador activa un Tabata desde el panel web, tu móvil lo recibe y suena en tiempo real. Toda la clase al mismo ritmo.',
  },
  {
    emoji: '📋',
    title: 'Entrenos programados',
    body: 'Tu maestro asigna sesiones con bloques, instrucciones y Tabatas. Aparecen en "Próximos entrenamientos" y se marcan al completarlos.',
  },
];

const STEPS_SOLO: OnboardingStep[] = [
  {
    emoji: '🥋',
    title: 'Entrena a tu ritmo',
    body: 'Sin club que te planifique, te conviertes en tu propio entrenador. TKDCore te da todas las herramientas de élite para prepararte para competir.',
  },
  {
    emoji: '🤖',
    title: 'Coach IA personalizado',
    body: 'Genera planes de entrenamiento adaptados a tu categoría, peso y objetivos de competición. La IA analiza tu fatiga y ajusta la carga semana a semana.',
  },
  {
    emoji: '⏱️',
    title: 'Tabata propio',
    body: 'Crea y guarda tus propios Tabatas con presets de combate. Sonido incluido para entrenar solo en el tatami sin mirar el móvil.',
  },
  {
    emoji: '❤️',
    title: 'Controla tu rendimiento',
    body: 'Conecta tu pulsómetro BLE para ver zonas cardíacas, TRIMP y VO2 Máx estimado. Sabe exactamente cómo reacciona tu cuerpo al entrenamiento.',
  },
];

export default function OnboardingModal() {
  const [visible, setVisible] = useState(false);
  const [profile, setProfile] = useState<ProfileType>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    SecureStore.getItemAsync(ONBOARDING_KEY)
      .then((value) => {
        if (!value) setVisible(true);
      })
      .catch(() => {});
  }, []);

  const handleSelectProfile = async (p: ProfileType) => {
    setProfile(p);
    setStep(0);
    await SecureStore.setItemAsync(PROFILE_KEY, p ?? 'solo').catch(() => {});
  };

  const handleFinish = async () => {
    setVisible(false);
    await SecureStore.setItemAsync(ONBOARDING_KEY, '1').catch(() => {});
  };

  const STEPS = profile === 'club' ? STEPS_CLUB : STEPS_SOLO;
  const isLast = step === STEPS.length - 1;
  const current = STEPS[step];

  // ── Pantalla de selección de perfil ──
  if (profile === null) {
    return (
      <Modal visible={visible} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.card}>
            <Text style={styles.emoji}>🏆</Text>
            <Text style={styles.title}>Bienvenido a TKDCore</Text>
            <Text style={styles.body}>
              La plataforma de taekwondo WT de alto rendimiento.{'\n'}¿Cómo vas a usar la app?
            </Text>

            <TouchableOpacity
              style={[styles.profileBtn, styles.profileBtnClub]}
              onPress={() => handleSelectProfile('club')}
            >
              <Text style={styles.profileBtnEmoji}>🏫</Text>
              <View style={styles.profileBtnText}>
                <Text style={styles.profileBtnTitle}>Entreno en un club</Text>
                <Text style={styles.profileBtnSub}>Mi entrenador planifica las sesiones</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.profileBtn, styles.profileBtnSolo]}
              onPress={() => handleSelectProfile('solo')}
            >
              <Text style={styles.profileBtnEmoji}>🥋</Text>
              <View style={styles.profileBtnText}>
                <Text style={styles.profileBtnTitle}>Entreno por mi cuenta</Text>
                <Text style={styles.profileBtnSub}>Me planifico yo mismo para competir</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  }

  // ── Pasos del onboarding según perfil ──
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.overlay}>
        <View style={styles.card}>
          {/* Progress dots */}
          <View style={styles.dots}>
            {STEPS.map((_, i) => (
              <View key={i} style={[styles.dot, i === step && styles.dotActive]} />
            ))}
          </View>

          <Text style={styles.emoji}>{current.emoji}</Text>
          <Text style={styles.title}>{current.title}</Text>
          <Text style={styles.body}>{current.body}</Text>

          <View style={styles.buttons}>
            {step > 0 && (
              <TouchableOpacity
                style={styles.btnSecondary}
                onPress={() => setStep((s) => s - 1)}
              >
                <Text style={styles.btnSecondaryText}>Anterior</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.btnPrimary}
              onPress={() => {
                if (isLast) handleFinish();
                else setStep((s) => s + 1);
              }}
            >
              <Text style={styles.btnPrimaryText}>
                {isLast ? '¡Empezar! 🚀' : 'Siguiente →'}
              </Text>
            </TouchableOpacity>
          </View>

          {!isLast && (
            <TouchableOpacity onPress={handleFinish}>
              <Text style={styles.skip}>Saltar</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.80)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    backgroundColor: '#0d1526',
    borderRadius: 24,
    padding: 28,
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderColor: '#1e3a5f',
    alignItems: 'center',
    gap: 0,
  },
  dots: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 20,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#1e3a5f',
  },
  dotActive: {
    backgroundColor: '#38bdf8',
    width: 24,
  },
  emoji: {
    fontSize: 56,
    marginBottom: 12,
  },
  title: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 10,
  },
  body: {
    color: '#94a3b8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 28,
  },
  buttons: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  btnPrimary: {
    flex: 1,
    backgroundColor: '#0284c7',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnPrimaryText: {
    color: '#fff',
    fontWeight: '900',
    fontSize: 15,
  },
  btnSecondary: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  btnSecondaryText: {
    color: '#94a3b8',
    fontWeight: '700',
    fontSize: 15,
  },
  skip: {
    color: '#475569',
    fontSize: 13,
    marginTop: 16,
    textDecorationLine: 'underline',
  },
  // Profile selection
  profileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    width: '100%',
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
  },
  profileBtnClub: {
    backgroundColor: '#0c1e35',
    borderColor: '#1e4a7a',
  },
  profileBtnSolo: {
    backgroundColor: '#0a1f18',
    borderColor: '#1a4a35',
  },
  profileBtnEmoji: {
    fontSize: 32,
  },
  profileBtnText: {
    flex: 1,
  },
  profileBtnTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 2,
  },
  profileBtnSub: {
    color: '#64748b',
    fontSize: 12,
  },
});


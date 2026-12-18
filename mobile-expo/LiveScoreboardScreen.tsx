import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as ScreenOrientation from "expo-screen-orientation";
import { Ionicons } from "@expo/vector-icons";
import { fetchApi } from "./api";

type LiveMatch = {
  matchId?: string;
  mat?: string;
  tournamentName?: string;
  chongName?: string;
  hongName?: string;
  chongScore?: number;
  hongScore?: number;
  chongGamJeom?: number;
  hongGamJeom?: number;
  round?: number;
  secondsLeft?: number;
  clockRunning?: boolean;
  status?: string;
  winner?: string;
  winnerName?: string;
  lastEventAt?: string;
};

const formatTime = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
};

export default function LiveScoreboardScreen({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [mat, setMat] = useState("1");
  const [match, setMatch] = useState<LiveMatch | null>(null);
  const [loading, setLoading] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  const [orientationError, setOrientationError] = useState(false);
  const orientationQueue = useRef<Promise<void>>(Promise.resolve());
  const { width, height } = useWindowDimensions();
  const landscape = width > height;

  useEffect(() => {
    if (!visible) return;
    let active = true;
    let previousLock: ScreenOrientation.OrientationLock | undefined;
    setOrientationError(false);

    orientationQueue.current = orientationQueue.current.then(async () => {
      try {
        previousLock = await ScreenOrientation.getOrientationLockAsync();
        if (active) await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
      } catch (error) {
        console.warn("No se pudo girar el marcador:", error);
        if (active) setOrientationError(true);
      }
    });

    return () => {
      active = false;
      orientationQueue.current = orientationQueue.current.then(async () => {
        if (previousLock === undefined) return;
        try {
          await ScreenOrientation.lockAsync(previousLock);
        } catch (error) {
          console.warn("No se pudo restaurar la orientación de la pantalla:", error);
        }
      });
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    let firstRead = true;

    const readMatch = async () => {
      try {
        const result = await fetchApi(`integrations/daedo/live?mat=${encodeURIComponent(mat)}`);
        if (!mounted) return;
        if (result.data) setMatch(result.data as LiveMatch);
        setConnectionError(false);
      } catch {
        if (mounted) setConnectionError(true);
      } finally {
        if (mounted && firstRead) {
          firstRead = false;
          setLoading(false);
        }
      }
    };

    setLoading(true);
    void readMatch();
    const timer = setInterval(() => void readMatch(), 1500);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [visible, mat]);

  const hasRecentEvent = Boolean(
    match?.lastEventAt && Date.now() - new Date(match.lastEventAt).getTime() < 5 * 60 * 1000,
  );
  const isFinished = match?.status === "FINISHED";
  const chongScore = Number(match?.chongScore) || 0;
  const hongScore = Number(match?.hongScore) || 0;
  const secondsLeft = Number(match?.secondsLeft) || 0;
  const displayName = (name: string | undefined, fallback: string) => name?.trim() || fallback;

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" supportedOrientations={["portrait", "landscape"]} onRequestClose={onClose}>
      <SafeAreaView style={styles.screen}>
        <StatusBar hidden />
        {orientationError && <Text style={styles.orientationWarning}>No se pudo activar la vista horizontal en este dispositivo.</Text>}
        <View style={[styles.header, landscape && styles.headerLandscape]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cerrar" style={styles.closeButton}>
            <Ionicons name="close" size={24} color="#cbd5e1" />
          </Pressable>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.kicker}>TKDCORE · COACH</Text>
            <Text style={styles.headerTitle}>Marcador en vivo</Text>
          </View>
          <View style={[styles.liveIndicator, hasRecentEvent && styles.liveIndicatorActive, isFinished && styles.liveIndicatorFinished]}>
            <View style={[styles.liveDot, hasRecentEvent && styles.liveDotActive, isFinished && styles.liveDotFinished]} />
            <Text style={[styles.liveText, hasRecentEvent && styles.liveTextActive, isFinished && styles.liveTextFinished]}>
              {isFinished ? "FINALIZADO" : hasRecentEvent ? "EN VIVO" : "ESPERANDO"}
            </Text>
          </View>
        </View>

        <View style={[styles.matPicker, landscape && styles.matPickerLandscape]}>
          <Text style={styles.matLabel}>TAPIZ</Text>
          {["1", "2", "3", "4"].map((number) => (
            <Pressable key={number} onPress={() => setMat(number)} style={[styles.matButton, mat === number && styles.matButtonActive]}>
              <Text style={[styles.matButtonText, mat === number && styles.matButtonTextActive]}>{number}</Text>
            </Pressable>
          ))}
        </View>

        {loading && !match ? (
          <View style={styles.emptyState}>
            <ActivityIndicator size="large" color="#38bdf8" />
            <Text style={styles.emptyTitle}>Conectando con el marcador</Text>
            <Text style={styles.emptyText}>Recibiendo datos del puente Daedo / KPNP · Tapiz {mat}</Text>
          </View>
        ) : !match ? (
          <View style={styles.emptyState}>
            <Ionicons name={connectionError ? "cloud-offline-outline" : "radio-outline"} size={48} color="#475569" />
            <Text style={styles.emptyTitle}>{connectionError ? "Sin conexión con el servidor" : "Esperando combate"}</Text>
            <Text style={styles.emptyText}>{connectionError ? "Comprueba la conexión e inténtalo de nuevo." : `No hay señal de marcador para el tapiz ${mat}.`}</Text>
          </View>
        ) : (
          <ScrollView key={landscape ? "landscape" : "portrait"} contentContainerStyle={[styles.boardContent, landscape && styles.boardContentLandscape]}>
            <View style={[styles.matchInfo, landscape && styles.matchInfoLandscape]}>
              <Text style={styles.tournament} numberOfLines={1}>{match.tournamentName || "COMBATE WT"}</Text>
              <Text style={styles.matchMeta}>TAPIZ {mat}{match.matchId ? `  ·  COMBATE ${match.matchId}` : ""}</Text>
            </View>

            {isFinished && (
              <View style={[styles.resultBanner, landscape && styles.resultBannerLandscape]}>
                <Ionicons name="trophy" size={19} color="#fbbf24" />
                <Text style={styles.resultText}>{match.winnerName ? `GANADOR · ${match.winnerName}` : "COMBATE FINALIZADO"}</Text>
              </View>
            )}

            <View style={styles.scoreRow}>
              <View style={[styles.corner, styles.chongCorner, landscape && styles.cornerLandscape]}>
                <Text style={styles.cornerName}>CHONG</Text>
                <Text style={styles.cornerSide}>AZUL</Text>
                <Text style={[styles.athleteName, landscape && styles.athleteNameLandscape]} numberOfLines={2}>{displayName(match.chongName, "Chong")}</Text>
                <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.score, landscape && styles.scoreLandscape]}>{chongScore}</Text>
                <View style={styles.penaltyRow}>
                  <Text style={styles.penaltyLabel}>GAM-JEOM</Text>
                  <Text style={styles.penaltyValue}>{Number(match.chongGamJeom) || 0}</Text>
                </View>
              </View>

              <View style={styles.centerColumn}>
                <Text style={styles.roundLabel}>{isFinished ? "FINAL" : `ASALTO ${Number(match.round) || 1} / 3`}</Text>
                <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.clock, isFinished && styles.clockFinished]}>{formatTime(secondsLeft)}</Text>
                <Text style={styles.clockCaption}>{match.clockRunning && !isFinished ? "RELOJ EN MARCHA" : "TIEMPO DE ASALTO"}</Text>
                <View style={[styles.sourceBadge, connectionError && styles.sourceBadgeError]}>
                  <Ionicons name={connectionError ? "cloud-offline-outline" : "radio-outline"} size={14} color={connectionError ? "#94a3b8" : "#7dd3fc"} />
                  <Text style={[styles.sourceText, connectionError && styles.sourceTextError]}>{connectionError ? "SIN CONEXIÓN" : "DAEDO / KPNP"}</Text>
                </View>
              </View>

              <View style={[styles.corner, styles.hongCorner, landscape && styles.cornerLandscape]}>
                <Text style={styles.cornerName}>HONG</Text>
                <Text style={styles.cornerSide}>ROJO</Text>
                <Text style={[styles.athleteName, landscape && styles.athleteNameLandscape]} numberOfLines={2}>{displayName(match.hongName, "Hong")}</Text>
                <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.score, landscape && styles.scoreLandscape]}>{hongScore}</Text>
                <View style={styles.penaltyRow}>
                  <Text style={styles.penaltyLabel}>GAM-JEOM</Text>
                  <Text style={styles.penaltyValue}>{Number(match.hongGamJeom) || 0}</Text>
                </View>
              </View>
            </View>

            {!landscape && <Text style={styles.footerNote}>Actualización automática cada 1,5 segundos</Text>}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#06090f" },
  orientationWarning: { color: "#fcd34d", textAlign: "center", fontSize: 12, padding: 6 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#172033" },
  headerLandscape: { paddingVertical: 4 },
  closeButton: { width: 48, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "#101827", borderWidth: 1, borderColor: "#243247" },
  headerTitleWrap: { flex: 1, marginLeft: 12 },
  kicker: { color: "#64748b", fontSize: 9, fontWeight: "800", letterSpacing: 1.4 },
  headerTitle: { color: "#f1f5f9", fontSize: 19, fontWeight: "800", marginTop: 2 },
  liveIndicator: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 20, borderWidth: 1, borderColor: "#334155", backgroundColor: "#111827" },
  liveIndicatorActive: { borderColor: "#17608a", backgroundColor: "#0c2032" },
  liveIndicatorFinished: { borderColor: "#475569", backgroundColor: "#111827" },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#64748b" },
  liveDotActive: { backgroundColor: "#38bdf8" },
  liveDotFinished: { backgroundColor: "#64748b" },
  liveText: { color: "#94a3b8", fontSize: 9, fontWeight: "800", letterSpacing: 0.6 },
  liveTextActive: { color: "#7dd3fc" },
  liveTextFinished: { color: "#cbd5e1" },
  matPicker: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#111827" },
  matPickerLandscape: { paddingVertical: 4 },
  matLabel: { color: "#64748b", fontSize: 10, fontWeight: "800", letterSpacing: 1, marginRight: 4 },
  matButton: { minWidth: 38, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: "#101827", borderWidth: 1, borderColor: "#243247" },
  matButtonActive: { backgroundColor: "#0c2a43", borderColor: "#17608a" },
  matButtonText: { color: "#94a3b8", fontSize: 13, fontWeight: "700" },
  matButtonTextActive: { color: "#bae6fd" },
  emptyState: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  emptyTitle: { color: "#e2e8f0", fontSize: 18, fontWeight: "800", marginTop: 16, textAlign: "center" },
  emptyText: { color: "#64748b", fontSize: 13, lineHeight: 20, marginTop: 8, textAlign: "center", maxWidth: 300 },
  boardContent: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 18, paddingVertical: 20 },
  boardContentLandscape: { paddingVertical: 4 },
  matchInfo: { alignItems: "center", marginBottom: 18 },
  matchInfoLandscape: { marginBottom: 4 },
  tournament: { color: "#e2e8f0", fontSize: 15, fontWeight: "800", letterSpacing: 0.8 },
  matchMeta: { color: "#64748b", fontSize: 10, fontWeight: "700", letterSpacing: 1, marginTop: 5 },
  resultBanner: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", padding: 12, backgroundColor: "#211b0d", borderWidth: 1, borderColor: "#7c5c1a", borderRadius: 12, marginBottom: 16 },
  resultText: { color: "#fbbf24", fontSize: 12, fontWeight: "900", letterSpacing: 0.5 },
  resultBannerLandscape: { padding: 5, marginBottom: 4 },
  scoreRow: { flexDirection: "row", alignItems: "stretch", gap: 10 },
  corner: { flex: 1, minWidth: 0, borderRadius: 18, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 18, alignItems: "center", justifyContent: "center" },
  cornerLandscape: { paddingVertical: 4 },
  chongCorner: { backgroundColor: "#0b1725", borderColor: "#17608a" },
  hongCorner: { backgroundColor: "#201116", borderColor: "#7c2938" },
  cornerName: { color: "#f1f5f9", fontSize: 19, fontWeight: "900", letterSpacing: 2 },
  cornerSide: { color: "#94a3b8", fontSize: 9, fontWeight: "800", letterSpacing: 2, marginTop: 3 },
  athleteName: { color: "#cbd5e1", minHeight: 42, textAlign: "center", textAlignVertical: "center", fontSize: 13, fontWeight: "700", marginTop: 12 },
  athleteNameLandscape: { minHeight: 20, marginTop: 2 },
  score: { color: "#fff", fontSize: 72, fontWeight: "900", lineHeight: 82, fontVariant: ["tabular-nums"] },
  scoreLandscape: { fontSize: 54, lineHeight: 60 },
  penaltyRow: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#334155", paddingTop: 10, marginTop: 4 },
  penaltyLabel: { color: "#94a3b8", fontSize: 9, fontWeight: "700", letterSpacing: 0.5 },
  penaltyValue: { color: "#fbbf24", fontSize: 19, fontWeight: "900" },
  centerColumn: { width: 90, alignItems: "center", justifyContent: "center" },
  roundLabel: { color: "#cbd5e1", fontSize: 10, fontWeight: "800", letterSpacing: 0.5, textAlign: "center" },
  clock: { color: "#fbbf24", fontSize: 34, fontWeight: "900", fontVariant: ["tabular-nums"] },
  clockFinished: { color: "#94a3b8" },
  clockCaption: { color: "#64748b", fontSize: 8, fontWeight: "700", textAlign: "center", marginTop: 2 },
  sourceBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, paddingVertical: 5, marginTop: 12, borderRadius: 8, backgroundColor: "#0c2032", borderWidth: 1, borderColor: "#1c3c55" },
  sourceBadgeError: { backgroundColor: "#111827", borderColor: "#334155" },
  sourceText: { color: "#7dd3fc", fontSize: 7, fontWeight: "800", letterSpacing: 0.3 },
  sourceTextError: { color: "#94a3b8" },
  footerNote: { color: "#475569", fontSize: 10, textAlign: "center", marginTop: 18 },
});

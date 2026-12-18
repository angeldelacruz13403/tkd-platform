import { useCallback, useEffect } from "react";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";

export default function useTabataRoundSound() {
  const player = useAudioPlayer(require("./assets/tabata-round-end.wav"));

  useEffect(() => {
    void setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: "mixWithOthers",
      shouldPlayInBackground: true,
    }).catch((error: unknown) => {
      console.warn("[Tabata] No se pudo preparar el audio:", error);
    });
  }, []);

  return useCallback(() => {
    try {
      void player.seekTo(0)
        .catch(() => {})
        .finally(() => {
          try {
            player.play();
          } catch (error: unknown) {
            console.warn("[Tabata] No se pudo reproducir el aviso de fin de ronda:", error);
          }
        });
    } catch (error: unknown) {
      console.warn("[Tabata] Error al reproducir aviso de fin de ronda:", error);
    }
  }, [player]);
}

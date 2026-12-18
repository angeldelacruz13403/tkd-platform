import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";
import * as BackgroundTask from "expo-background-task";

export const HEALTH_SYNC_TASK = "tkdcore-health-sync";
const TOKEN_KEY = "tkd_session_token";
const ATHLETE_KEY = "tkd_session_athlete_id";

export async function clearHealthSession() {
  if (Platform.OS !== "android") return;
  await Promise.all([
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(ATHLETE_KEY),
  ]);
}

// Una tarea legacy que despierte antes de desregistrarse nunca lee ni guarda salud.
if (Platform.OS === "android" && !TaskManager.isTaskDefined(HEALTH_SYNC_TASK)) {
  TaskManager.defineTask(HEALTH_SYNC_TASK, async () => BackgroundTask.BackgroundTaskResult.Success);
}

export async function unregisterHealthBackgroundSync() {
  if (Platform.OS !== "android") return;
  if (await TaskManager.isTaskRegisteredAsync(HEALTH_SYNC_TASK)) {
    await BackgroundTask.unregisterTaskAsync(HEALTH_SYNC_TASK);
  }
}

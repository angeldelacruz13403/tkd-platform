import React, { useMemo, useState, type ReactNode } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { getTrainingCategoryId, TRAINING_CATEGORIES } from "./training-categories";

type FolderSession = { id?: string; type?: string | null };

type TrainingFoldersProps<T extends FolderSession> = {
  sessions: T[];
  renderSession: (session: T) => ReactNode;
};

export default function TrainingFolders<T extends FolderSession>({ sessions, renderSession }: TrainingFoldersProps<T>) {
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const hasOtherSessions = sessions.some((session) => getTrainingCategoryId(session.type) === "other");
  const folders = useMemo(() => [
    ...TRAINING_CATEGORIES.map((category) => ({ id: category.id, label: category.label })),
    ...(hasOtherSessions ? [{ id: "other", label: "Otros" }] : []),
  ], [hasOtherSessions]);
  const visibleSessions = selectedFolder
    ? sessions.filter((session) => getTrainingCategoryId(session.type) === selectedFolder)
    : [];
  const activeFolder = folders.find((folder) => folder.id === selectedFolder);

  if (selectedFolder && activeFolder) {
    return (
      <View style={{ marginTop: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
          <TouchableOpacity
            onPress={() => setSelectedFolder(null)}
            accessibilityRole="button"
            accessibilityLabel="Volver a las carpetas de entrenamientos"
            style={{ padding: 6, marginRight: 6 }}
          >
            <Ionicons name="arrow-back" size={19} color="#38bdf8" />
          </TouchableOpacity>
          <View>
            <Text style={{ color: "#f8fafc", fontSize: 13, fontWeight: "800" }}>{activeFolder.label.toUpperCase()}</Text>
            <Text style={{ color: "#94a3b8", fontSize: 10, marginTop: 2 }}>{visibleSessions.length} sesiones completadas</Text>
          </View>
        </View>
        {visibleSessions.length
          ? visibleSessions.map((session, index) => <React.Fragment key={session.id || `${selectedFolder}-${index}`}>{renderSession(session)}</React.Fragment>)
          : <Text style={{ color: "#94a3b8", fontSize: 11, lineHeight: 16, padding: 12 }}>Esta carpeta está vacía. Al registrar una sesión, asígnale este tipo para archivarla aquí.</Text>}
      </View>
    );
  }

  return (
    <View style={{ marginTop: 16 }}>
      <Text style={{ color: "#f8fafc", fontSize: 12, fontWeight: "800", marginBottom: 4 }}>CARPETAS DE ENTRENAMIENTOS</Text>
      <Text style={{ color: "#94a3b8", fontSize: 10, lineHeight: 15, marginBottom: 10 }}>Organiza las sesiones completadas por tipo. Cada carpeta reúne su historial.</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {folders.map((folder) => {
          const count = sessions.filter((session) => getTrainingCategoryId(session.type) === folder.id).length;
          return (
            <TouchableOpacity
              key={folder.id}
              onPress={() => setSelectedFolder(folder.id)}
              accessibilityRole="button"
              accessibilityLabel={`${folder.label}, ${count} sesiones`}
              style={{ width: "48%", minHeight: 74, flexGrow: 1, backgroundColor: "#0b111e", borderRadius: 12, borderWidth: 1, borderColor: "#1e293b", padding: 11, flexDirection: "row", alignItems: "center", gap: 9 }}
            >
              <Ionicons name="folder-outline" size={22} color="#38bdf8" />
              <View style={{ flex: 1 }}>
                <Text style={{ color: "#e2e8f0", fontSize: 11, fontWeight: "800" }}>{folder.label}</Text>
                <Text style={{ color: "#64748b", fontSize: 10, marginTop: 3 }}>{count} sesiones</Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color="#64748b" />
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

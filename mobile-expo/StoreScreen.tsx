import React from "react";
import { ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TRAINING_CATEGORIES } from "./training-categories";
import PhysicalBlockCatalog from "./PhysicalBlockCatalog";

const products = [
  {
    title: "Bloques de entrenamiento",
    description: "Paquetes progresivos de 12 o 13 sesiones, organizados por objetivo y nivel.",
    icon: "barbell-outline" as const,
    status: "Para revisión",
  },
  {
    title: "Módulos especializados",
    description: "Espacio para futuras herramientas y servicios adicionales de TKDCore.",
    icon: "apps-outline" as const,
    status: "Próximamente",
  },
];

export default function StoreScreen() {
  return (
    <ScrollView>
      <View style={{ backgroundColor: "#0b111e", borderRadius: 16, borderWidth: 1, borderColor: "#1e293b", padding: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Ionicons name="bag-handle-outline" size={26} color="#38bdf8" />
          <View style={{ flex: 1 }}>
            <Text style={{ color: "#f8fafc", fontSize: 18, fontWeight: "900" }}>Tienda TKDCore</Text>
            <Text style={{ color: "#94a3b8", fontSize: 11, lineHeight: 16, marginTop: 3 }}>
              Seis bloques iniciales de 12 sesiones están disponibles para revisión. La tienda aún no gestiona precios ni compras.
            </Text>
          </View>
        </View>
      </View>

      {products.map((product) => (
        <View key={product.title} style={{ backgroundColor: "#0b111e", borderRadius: 15, borderWidth: 1, borderColor: "#1e293b", padding: 15, marginTop: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Ionicons name={product.icon} size={22} color="#7dd3fc" />
            <View style={{ flex: 1 }}>
              <Text style={{ color: "#f8fafc", fontSize: 14, fontWeight: "800" }}>{product.title}</Text>
              <Text style={{ color: "#94a3b8", fontSize: 11, lineHeight: 16, marginTop: 4 }}>{product.description}</Text>
            </View>
            <Text style={{ color: "#fbbf24", fontSize: 9, fontWeight: "800" }}>{product.status.toUpperCase()}</Text>
          </View>
          {product.title === "Bloques de entrenamiento" && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
              {TRAINING_CATEGORIES.map((category) => (
                <View key={category.id} style={{ borderRadius: 14, backgroundColor: "#111827", borderWidth: 1, borderColor: "#263449", paddingHorizontal: 9, paddingVertical: 6 }}>
                  <Text style={{ color: "#cbd5e1", fontSize: 10, fontWeight: "700" }}>{category.label}</Text>
                </View>
              ))}
            </View>
          )}
          {product.title === "Bloques de entrenamiento" && <PhysicalBlockCatalog />}
        </View>
      ))}

      <View style={{ backgroundColor: "#082f49", borderRadius: 12, borderWidth: 1, borderColor: "#075985", padding: 12, marginTop: 12, marginBottom: 16 }}>
        <Text style={{ color: "#bae6fd", fontSize: 11, fontWeight: "800" }}>Sin precios ni cobros por ahora</Text>
        <Text style={{ color: "#bae6fd", fontSize: 10, lineHeight: 15, marginTop: 3 }}>
          Las sesiones son borradores que requieren revisión de un entrenador cualificado. No hay compras ni pagos habilitados.
        </Text>
      </View>
    </ScrollView>
  );
}

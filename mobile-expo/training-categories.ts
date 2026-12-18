export const TRAINING_CATEGORIES = [
  { id: "physical", label: "Físico", type: "INTERVALS_HIGH_LOAD", aliases: ["INTERVALS_HIGH_LOAD", "HIGH_INTENSITY_INTERVALS", "STRENGTH_POWER", "PHYSICAL", "PHYSICAL_CONDITIONING"] },
  { id: "technical", label: "Técnico", type: "POOMSAE_TECHNICAL", aliases: ["TECHNICAL", "TECHNICAL_POOMSAE", "POOMSAE_TECHNICAL"] },
  { id: "technical-tactical", label: "Técnico-táctico", type: "SPARRING_TACTICAL", aliases: ["SPARRING_TACTICAL", "TECHNICAL_TACTICAL"] },
  { id: "combat", label: "Combate", type: "SPARRING_DAEDO", aliases: ["SPARRING_DAEDO", "COMBAT", "COMBATE"] },
  { id: "tactical", label: "Táctico", type: "TACTICAL", aliases: ["TACTICAL", "TACTIC", "TACTICO"] },
  { id: "cardio", label: "Cardio", type: "RECOVERY_AEROBIC", aliases: ["RECOVERY_AEROBIC", "CARDIO", "AEROBIC", "RUNNING"] },
] as const;

export type TrainingCategoryId = (typeof TRAINING_CATEGORIES)[number]["id"];

export function getTrainingCategoryId(type: string | null | undefined): TrainingCategoryId | "other" {
  const normalizedType = typeof type === "string" ? type.trim().toUpperCase() : "";
  return TRAINING_CATEGORIES.find((category) =>
    (category.aliases as readonly string[]).includes(normalizedType)
  )?.id || "other";
}

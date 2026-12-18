import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { trainingDocumentHtml } from './training-document';
import type { TrainingDocument } from './training-document';

export { trainingDocumentHtml } from './training-document';

export async function shareTrainingPdf(training: TrainingDocument) {
  const html = trainingDocumentHtml(training);
  if (!(await Sharing.isAvailableAsync())) throw new Error("Este dispositivo no permite compartir archivos PDF.");
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Guardar o compartir entrenamiento", UTI: "com.adobe.pdf" });
}

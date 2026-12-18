# TKDCore — Aplicación Móvil (Expo Go & APK)

Aplicación móvil oficial del **Ecosistema TKDCore**, desarrollada con **React Native** y **Expo**, optimizada para ejecutarse inmediatamente con **Expo Go** y para compilarse en formato **APK de Android**.

En Android, la app permite las orientaciones vertical y horizontal según la configuración de giro del dispositivo. El marcador en vivo solicita la orientación horizontal mientras está abierto y restaura la anterior al cerrarse.

## IPA de iOS sin firma

Hay dos flujos equivalentes de GitHub Actions que generan el artefacto `app-ios-ipa` (un `app-ios.ipa` sin firma) en macOS, con `npm ci`, Node 24 (exigido por Expo SDK 58 / React Native 0.88) y el identificador existente `com.taekwondo.globalhub`. Ambos se lanzan manualmente (`workflow_dispatch`) o al publicar un tag `v*`, con un límite de 45 minutos:

- `.github/workflows/build-ios.yml` de **este repositorio Expo** (**Build iOS (unsigned IPA)**): usa `scripts/ci/disable-ios-codesign.js` y detecta dinámicamente el `.xcworkspace` y el `scheme`. Lanzamiento: `gh workflow run build-ios.yml` y descarga con `gh run download --name app-ios-ipa`.
- `.github/workflows/build-ios.yml` del **monorepo principal** (**Build iOS IPA without signing**): registra `mobile-expo` como submódulo, por lo que antes de ejecutarlo hay que publicar su URL en `.gitmodules`, subir el commit de Expo y actualizar el commit referenciado. Las modificaciones locales que no estén en ese commit no llegarán al runner.

En ambos casos el proyecto nativo se genera con `expo prebuild --platform ios --no-install` (no interactivo mediante `CI=1`), se amplía `post_install` del `Podfile` para fijar `CODE_SIGNING_ALLOWED=NO`, `CODE_SIGNING_REQUIRED=NO` y `CODE_SIGN_IDENTITY=''` en todos los targets y resource bundles, se ejecuta `pod install` y se compila con `xcodebuild build` en `Release` para `iphoneos` sin firma.

El IPA resultante no está firmado: no se puede instalar directamente en un iPhone ni publicar en TestFlight o App Store. Está pensado para firmarse en el dispositivo con una cuenta gratuita de Apple mediante SideStore, AltStore o iloader (renovación cada 7 días, hasta 3 apps). La compilación requiere que el runner de macOS pueda descargar las dependencias y no implica que la app se haya probado en un dispositivo. Este flujo afecta solo a Expo; el cliente Flutter conserva sus propios requisitos de compilación y firma.

## Servidor compartido con PC

La siguiente compilación de prueba Expo 2.1.19 (código 30) usa `https://tkdcore.eu/api/v1` por defecto. Conserva la opción de introducir otro servidor en la app; las APK ya instaladas no cambian de dirección hasta actualizarse. No se publica automáticamente en el canal ADMIN. Antes de instalarla sobre una versión anterior hay que verificar que comparte paquete y certificado.

La versión 2.1.18 (código Android 29) usa `https://serverfotos.tail15c03f.ts.net:8443/api/v1`, el mismo backend que TKDCore para Windows. Acceso, entrenamientos, telemetría, Copilot y consulta de actualizaciones pasan por esa API; no se incluyen secretos del servicio IA en la APK. El botón «Por Defecto» recupera este destino desde `app.json`, sin volver a Vercel. No necesita Tailscale cuando el Funnel del servidor está activo.

Esta APK sigue siendo TKDCore para clubes y atletas: no incorpora el puente UDP/OVR ni la base de datos local de Daedo FOP del PC. Competición permanece en su producto separado (puerto 10000). Instalar la APK no publica una versión en el canal ADMIN; las instalaciones anteriores deben recibir primero esta APK compatible con su firma para cambiar el servidor predeterminado. No desinstalar la app como primer paso.

## Cerrar ventanas y sesión

Los modales de la app se cierran con **X**, etiqueta accesible «Cerrar» y objetivo táctil de 48 × 48. No sustituye a guardar, finalizar entrenamientos ni cancelar operaciones destructivas. Las alertas nativas de Android/iOS conservan los botones y confirmaciones del sistema; `Alert.alert` no admite una X personalizada.

«Cerrar sesión» está disponible en las cabeceras de atleta, coach/club y ADMIN, y en cuentas familiares sin ficha. Si hay un entrenamiento o temporizador protegido abierto, se mantiene la sesión y se pide finalizarlo y guardarlo primero. El cierre de una ventana no finaliza el entrenamiento. `EXTERNAL_CLUB` sigue sin acceso a los módulos internos móviles (su inscripción continúa en la web).

Pruebas dirigidas: `node --test tests\session-controls.test.cjs tests\navigation-profile.test.cjs tests\app-updates-ui.test.cjs tests\app-updates-cancel.test.cjs tests\readiness-import.test.cjs`.

## Actualizaciones APK desde ADMIN

La APK nativa 2.1.9 (código 20) incorpora el canal Expo: consulta versiones nuevas en Mi ficha (atleta), dashboard (coach) o cuenta (ADMIN), siempre fuera del entrenamiento. Descarga privada, comprobación SHA-256/paquete/versión/certificado y botón para abrir el instalador Android con confirmación. Expo Go y APK anteriores necesitan una primera distribución nativa; no usa EAS OTA. Mantener el keystore instalado. Véase [configuración Storage, publicación, compilación y límites](..\docs\mobile-apk-updates.md).

---

## 📱 Características de la App

1. **Telemetría Cardíaca en Vivo (BLE)**:
   - Monitorización continua de pulsaciones (BPM) con animación de latido sincronizada.
   - Desglose en tiempo real de las 5 Zonas de Frecuencia Cardíaca WT (Z1 Recuperación a Z5 Anaeróbico láctico).
   - Cálculo del índice de estrés interno **TRIMP de Banister**.
   - Prueba de recuperación cardíaca a 60 segundos (**HRR**).
   - La pantalla permanece encendida mientras la app está en primer plano.

2. **Marcador Oficial de Combate WT (Simulador Daedo Gen 3 & KPNP)**:
   - Panel de combate oficial: **Chong (Azul)** vs **Hong (Rojo)**.
   - Contador de asaltos (R1, R2, R3) con temporizador oficial de 2 minutos.
   - Botones de puntuación oficial:
     - Puño cerrado (+1)
     - Patada al peto (+2)
     - Patada con giro al peto (+4)
     - Patada a la cabeza (+3)
     - Patada con giro a la cabeza (+5)
     - Penalizaciones (**Gam-Jeom**) que otorgan +1 punto directo al rival.
   - Indicador de asaltos ganados.

3. **Asistente Táctico con IA (Modelo v2.4 Adaptive)**:
   - Generación de recomendaciones tácticas personalizadas según nivel de fatiga.
   - 95.2% de precisión predictiva.
   - Sugerencia de microciclos semanales (sparring, potencia reactiva, recuperación activa).

4. **Ficha Biométrica del Atleta**:
   - Readiness Score (0-100%).
   - VO2 Máx estimado y FC de reposo.
   - Categorías oficiales World Taekwondo (-49kg, -58kg, -68kg, -80kg, etc.).
   - Historial de victorias / derrotas y técnica predilecta.
   - Sincronización en vivo con el backend Next.js de serverfotos.

5. **Mi Club**:
   - Atletas: consulta de clases asignadas, cuotas propias, vídeos privados y logros habilitados.
   - Entrenadores y responsables de club: creación de clases compartidas y matrículas múltiples, registro/conciliación manual de cuotas, consulta de vídeos y administración de gamificación.
   - Administradores: acceso a la vista de club y selección explícita del club al crear movimientos o vídeos.
   - La API sigue aplicando los límites de plan y el aislamiento del club; un acceso denegado se muestra como error en la app y no se sustituye por datos de muestra.

6. **Tabata Timer**:
   - Apartado independiente con temporizador configurable de trabajo, descanso y rondas.
   - Incluye controles para iniciar, pausar, reanudar y reiniciar.
   - Al iniciar el modo avanzado se abre la pantalla de entrenamiento y su temporizador aparece debajo de las pulsaciones, con fase, serie, siguiente ejercicio y controles. El cronómetro total sigue independiente; minimizar no reinicia el reloj. Terminar un bloque detiene su reloj, pero el entrenamiento solo se cierra con «Finalizar entreno».
   - Configuración inicial: 20 segundos de trabajo, 10 segundos de descanso y 8 rondas.
   - «Configuración avanzada» permite hasta 20 Tabatas con hasta 50 series cada una: nombre del ejercicio, activación, duplicado, borrado y tiempos independientes. Preparación de 0 a 300 s, trabajo de 1 a 3600 s y descansos de 0 a 3600 s.
   - Se puede aplicar la edición a todas las Tabatas o copiar la seleccionada a todas. Incluye descanso final opcional, avisos sonoros y lectura del ejercicio en español (requiere una voz instalada).
   - El descanso entre Tabatas y la vuelta a la calma admiten cuenta atrás o cronómetro manual; en este último se pulsa «Siguiente» para continuar. Cero segundos desactiva una fase de cuenta atrás.
   - Los bloques programados (`blocks[].tabata.advanced`) y los ejercicios de planes IA (`sessions[].blocks[].exercises[].timer.advanced`) cargan el motor avanzado existente. Si `advanced` está presente es autoritativo: se valida íntegramente y cualquier error se muestra sin sustituirlo por el básico.
   - En la selección programada, el personal con permisos puede editar el avanzado y pulsar «Aceptar ajustes» para guardar mediante el callback de bloques y `PUT /trainings` con `{ id, blocks }`. Solo se editan sesiones `SCHEDULED`; no se cambian sesiones en curso ni históricas. La respuesta debe devolver `data.blocks` conservando `advanced`; un servidor antiguo que lo descarte produce un error visible. La API sigue verificando rol y club.
   - Iniciar, pausar, saltar fases, reiniciar y cerrar nunca guardan en la API. Los cinco campos básicos se conservan al guardar el avanzado; editar controles básicos tampoco lo sobrescribe. Los cambios de ejercicios IA y del temporizador local no modifican el plan publicado ni crean sesiones.
   - Contrato: siguen siendo obligatorios `workSeconds`, `rounds`, `roundRestSeconds`, `exerciseRestSeconds`, `preparationSeconds`; `blocks` es opcional (1–50). `advanced` usa exactamente `advanced-tabata.ts`: `{ blocks: [{ name, preparationSeconds, rounds: [{ name, workSeconds, restSeconds, enabled }] }], blockRestSeconds, blockRestMode, cooldownSeconds, cooldownMode, finalRoundRest, sound }`. Ambos modos admiten `countdown` o `stopwatch`; los booleanos son estrictos. Avanzado limita a 20 Tabatas y 50 series; convertir un básico mayor requiere ajustarlo explícitamente, nunca se recorta silenciosamente.
   - El modo básico sigue disponible para configuraciones sin `advanced`. No incorpora reproducción de música externa.
   - Las sesiones de clase obtenidas de `GET /classes/[id]/trainings` muestran bloques y configuración avanzada **solo lectura** en Mi Club. No se conectan al callback de edición individual ni se guardan en `/trainings`; la creación compartida previa conserva `POST /classes/[id]/trainings`. No se añade edición de sesiones de clase.
   - El PDF compartido de entrenamientos usa el avanzado autoritativo: enumera Tabatas y series (incluidas las desactivadas), nombres, preparación, trabajo/descanso, modos manuales, vuelta a la calma, descanso final y sonido. La duración automática excluye cronómetros manuales y se identifica como variable cuando procede. Un avanzado inválido bloquea la exportación en lugar de imprimir tiempos básicos engañosos. Sin `advanced`, se mantienen los parámetros básicos de legado.
   - Pruebas: `node --test tests\\saved-tabata.test.cjs tests\\training-document.test.cjs`, `npx --yes --package=node@22 node --test tests\\advanced-tabata.test.cjs` y `npx tsc --noEmit`. Incluyen HTML escapado, exportación nativa simulada y aislamiento de clases.
   - Validación Android sin APK: desde `android`, con SDK y JDK 17 configurados, `.\\gradlew.bat :app:compileDebugKotlin --offline --no-daemon`. No ejecuta EAS, instalación ni despliegue. iOS requiere macOS/Xcode.

7. **Historial de entrenamientos realizados**:
   - Los atletas consultan sus sesiones completadas.
   - En «Ver pulsaciones por ejercicio» se muestran media, máximo y muestras de cada bloque programado; la curva usa muestras registradas aproximadamente cada cinco segundos con el pulsómetro conectado.
   - Los entrenamientos anteriores pueden mostrar solo el resumen por bloque, sin curva individual; no se reconstruyen muestras que no se guardaron.
   - Los entrenadores consultan las sesiones completadas de los atletas de su roster.

8. **Carpetas
   - El historial de sesiones completadas se organiza en carpetas de físico, técnico, técnico-táctico, combate, táctico y cardio.
   - Al registrar una sesión, el entrenador selecciona su tipo y queda archivada en la carpeta correspondiente.
   - Las carpetas vacías se muestran desde el inicio para que la clasificación sea consistente. Los bloques comerciales, niveles y compras siguen pendientes.

9. **Tienda**:
    - Apartado disponible para entrenadores en la app y el panel web.
    - Incluye seis bloques iniciales de 12 sesiones: físico, técnico, técnico-táctico, combate, táctico y cardio. Son borradores pendientes de revisión por un entrenador cualificado.
    - Reserva espacio para futuros productos/módulos. No hay precios, pagos ni compras habilitados.

---

## 🚀 Cómo ejecutar en Expo Go (En 5 segundos)

1. Abre un terminal en la carpeta `mobile-expo`:
   ```bash
   cd mobile-expo
   npm start
   ```
2. Aparecerá un **código QR** en el terminal y se abrirá el navegador.
3. En tu teléfono móvil:
   - **Android**: Abre la app **Expo Go** (descárgala gratis de Google Play Store) y pulsa en **"Scan QR code"**.
   - **iPhone**: Abre la cámara nativa y escanea el código QR para abrir con Expo Go.
4. La aplicación cargará al instante en tu teléfono sin necesidad de compilar nada.

---

## 📦 Cómo generar el archivo APK para Android

Para generar un archivo **.apk** instalable en cualquier dispositivo Android sin pasar por Google Play Store:

### Opción A: Compilación en la Nube con EAS (Recomendada, no requiere Android Studio)

1. Instala EAS CLI globalmente (si no lo tienes):
   ```bash
   npm install -g eas-cli
   ```
2. Inicia sesión o crea una cuenta gratuita de Expo:
   ```bash
   npx eas login
   ```
3. Ejecuta el comando de generación de APK:
   ```bash
   npx eas build -p android --profile preview
   ```
   *El perfil `preview` está configurado en `eas.json` con `"buildType": "apk"`. Los servidores de Expo compilarán la app y te darán un enlace directo para descargar el archivo `.apk` a tu teléfono.*

Para generar la variante con herramientas de coach y administración:
```bash
npx eas build -p android --profile trainer
```
Ambos perfiles producen APK instalables. La versión actual es `2.1.7` (Android versionCode `18`).

### Opción B: Compilación Local (Requiere Android SDK y Java)

Si tienes Android Studio instalado en tu equipo:
```bash
npx eas build -p android --profile preview --local
```
Para generar un APK independiente con el bundle JavaScript integrado:
```bash
npx expo prebuild --platform android --no-install --non-interactive
cd android
gradlew.bat assembleRelease --no-daemon
```
El archivo queda en `android/app/build/outputs/apk/release/app-release.apk`. El firmado actual usa la clave de depuración del proyecto; es instalable para pruebas, pero no es una clave de publicación de Google Play. No puede actualizar una instalación firmada con otro certificado: para conservar sus datos, utiliza la APK de EAS con la misma firma que la instalada.

En Windows utiliza Gradle directamente (EAS `--local` no está soportado), Node.js 22.13 o superior y JDK 17. Si Ninja indica `Filename longer than 260 characters`, configura un `buildStagingDirectory` corto para CMake y `-DCMAKE_OBJECT_PATH_MAX=240`; ambos ajustes se han validado mediante un script de inicialización de Gradle, sin modificar la lógica de la aplicación. La compilación local con `-PreactNativeArchitectures=arm64-v8a` genera una APK solo para dispositivos ARM64.


## Ejecuciones de bloques y cierre explícito

- Al iniciar una sesión registrada se abre el primer intento. Cada selección de bloque (incluido repetir el mismo) cierra el activo y añade otro registro; nunca se reemplazan intentos anteriores.
- **Terminar bloque** cierra exclusivamente el intento activo, incluso si se eligió por error. No inicia otro bloque ni finaliza el entrenamiento. Puedes elegir cualquier bloque después.
- **Finalizar entreno**, confirmado por atleta o entrenador, es la única acción que guarda `COMPLETED`. Ni la duración planificada, ni terminar un Tabata básico/avanzado, ni cerrar el último bloque completan la sesión.
- El reloj independiente de la pestaña Tabata solo carga configuraciones. No cambia la ejecución persistida. Dentro de una sesión, reiniciar/pausar el reloj tampoco reinicia el tiempo ni las PPM del intento; elegir o repetir un bloque sí crea otro intento.
- `TrainingBlockMetric.id` identifica la ejecución, no el bloque del plan. Los campos opcionales compatibles son `sourceBlockId`, `attemptNumber` (desde 1), `repeated`, `startedAt` ISO y `endedAt` ISO. `blocks`/`blockMetrics` conservan todos los intentos iniciados; `bpmSeries.blockId` identifica el intento exacto. Los datos históricos sin estos campos mantienen sus IDs y curvas.
- `blockTelemetry` sigue viajando por la API existente de telemetría. `currentBlock` conserva su forma; `awaitingBlock: true` indica que no hay intento activo. Las PPM entre intentos siguen en la curva de sesión sin `blockId`, sin asignarlas al último bloque cerrado. Los tiempos se calculan con fechas absolutas, sin saltos artificiales de duración.
- Se reanuda el estado vivo conservando IDs, inicio de sesión, intentos, tiempos y curva. Si el entrenador finaliza una sesión controlada por el atleta, consulta el último estado vivo antes de guardar el resumen; el atleta comprueba el estado cada segundo, sujeto a latencia de red. El runner del coach puede observar y finalizar una sesión controlada por el atleta; en sesiones propias controla los bloques y el Tabata compartido sin publicar PPM ficticias. La web puede controlar la clase y los móviles adoptan los cambios remotos.
- Historial, detalle de PPM y PDF muestran intentos repetidos e ID de ejecución; el PDF también está disponible en el historial completado.
- Límites: la reanudación requiere una instantánea recibida por la API; no hay una cola offline ni garantía de guardar cambios si se mata la app sin conectividad. Las pruebas ejercitan el motor y los handlers/hooks reales con puentes nativos simulados; no sustituyen una prueba BLE/dispositivo físico. Este cambio no genera APK ni modifica versiones.

Validación desde `mobile-expo` en PowerShell (sin instalar herramientas):

```powershell
npx tsc --noEmit
node --require .\tests\register-typescript.cjs --test (Get-ChildItem tests\*.test.cjs).FullName
```

La cobertura incluye reloj real, exceso de duración, selección errónea, cierre manual, repetición, pausa entre intentos, reanudación JSON/legacy, fin del reloj sin fin de sesión, finalización explícita por ambos roles y PDF por intento.

Al volver de segundo plano, Expo consulta primero un posible cierre remoto y recupera el tiempo con el reloj absoluto, tanto en intento activo como en `awaitingBlock`. No completa ni guarda la sesión por ese tiempo transcurrido. Una sesión conocida como `COMPLETED` no se rehidrata por respuestas antiguas. El servidor sigue siendo responsable de rechazar pings tardíos de sesiones completadas (un cliente en segundo plano puede tardar en recibir el cierre).

Contrato de índices: `currentBlock.index` apunta al intento dentro de `blockTelemetry.blocks`, NO a la definición del plan. Para seleccionar/mostrar la definición se resuelve `sourceBlockId` (o `id` en datos legacy) contra los bloques del plan. Así una secuencia A, B, A repetida conserva `index=2` al reanudar, mientras la selección del plan sigue siendo A (índice 0).

## Cronómetro e importación de salud

El reloj principal muestra tiempo de entrenamiento **transcurrido**, desde cero y sin límite por la duración prevista. El bloque muestra también tiempo transcurrido, no restante. El cronómetro de sesión continúa entre bloques y no se reinicia al repetir. Los relojes de trabajo/descanso Tabata son auxiliares y no sustituyen el tiempo guardado ni finalizan el entrenamiento.

Readiness no lee ni guarda Health Connect al entrar, iniciar sesión o volver a primer plano. La antigua tarea automática se desregistra y sus credenciales se retiran; si despierta antes de retirarse no lee ni envía datos. «Importar datos de salud» solicita acceso y abre un popup de solo lectura con las métricas y las horas de sueño realmente leídas. Solo «Confirmar importación» las envía; no muestra controles manuales ni envía calidad estimada del sueño, RPE, estrés o sueño por defecto. Una lectura vacía o fallida bloquea la confirmación. «Registrar datos manualmente» abre un formulario separado con sueño, calidad, esfuerzo y estrés, sin leer Health Connect, y se guarda con «Guardar y calcular». Cancelar descarta el borrador y los errores conservan el popup para reintentar. No se eliminan registros ya guardados; la API conserva los campos no enviados. Las métricas sin permiso/disponibilidad se indican, no se inventan.

El registro manual exige marcar cada campo que se quiera añadir o corregir; empieza sin seleccionar valores por defecto. Los campos muestran si están pendientes, registrados manualmente o importados de Health Connect. Los históricos sin procedencia guardada se indican sin inventar su origen. El sueño importado no se sobrescribe al registrar únicamente estrés. Calidad del sueño y estrés son subjetivos y no se importan ni se deducen del reloj. Los avisos estimados enumeran solo los campos que faltan.

El equipo incluye «Aún no importado» para los atletas sin registro de salud del día, incluso si el cron ya generó un cálculo neutro o existe RPE derivado de entrenamientos; esos cálculos se excluyen del promedio y recomendaciones. Los registros manuales válidos también cuentan como datos, sin exigir Health Connect. Aplicar primero `deploy\\supabase-schema.sql` (columna idempotente `athlete_daily_status.input_sources`), después publicar API y actualizar app. No se modifican las fórmulas de puntuación.

Pruebas: `tests\\readiness-import.test.cjs`, `tests\\training-session-ui.test.cjs` y `admin-panel\\tests\\readiness.test.ts` cubren selección, procedencia, preservación, ausencia de datos y cronómetro. Flutter incorpora consulta y registro manual; su importación nativa Health Connect sigue sin estar disponible y se informa en pantalla. No se afirma paridad de importación.

## Navegación, club de procedencia y privacidad

La barra principal agrupa **Entreno** (Entrenamientos, Pulsaciones y Tabata), **Mi club** cuando hay acceso, **Más (+)**, **Historial** y **Mi ficha**. El menú + usa tarjetas con iconos; **Panel Coach** solo aparece para el rol firmado COACH, nunca en el acceso sin sesión. Más se abre inmediatamente y actualiza la sesión firmada en `/auth/session` en segundo plano, mostrando progreso o error sin reiniciar el entrenamiento ni duplicar solicitudes. Una respuesta tardía no restaura una sesión cerrada. Esta corrección se refiere al menú principal (+), no modifica la confirmación de cambios de bloque sincronizados. **Hacer Maestro** concede el rol COACH a la cuenta vinculada y conserva su ficha e historial de atleta; los maestros ya marcados se sincronizan al iniciar o refrescar sesión. El personal de club y administración conserva sus módulos de gestión.

Un atleta independiente puede indicar **Club de procedencia (opcional)** desde Mi ficha → Modificar datos opcionales. Es información para el administrador, no una afiliación: se guarda en `athletes.club_name` únicamente sin `club_id`. El administrador lo ve como **Club declarado** en Gestión de Usuarios. Se conserva el schema existente, sin migración.

Las opciones de club del atleta requieren una afiliación real y un plan de club SEMIPRO o PRO vigente, incluidos los ajustes manuales autorizados; el plan individual no concede acceso al club. La API aplica los permisos aunque se intente abrir una ruta directamente. Los entrenamientos propios se resuelven por `user_id` firmado y se filtran por atleta, sin seleccionar a otra persona por nombre; cambiar de cuenta limpia los datos de sesión anteriores. `tests\\navigation-profile.test.cjs` prueba tarjetas por rol y guardado informativo sin modificar afiliación.

## Historia, puntos mensuales y familia

Mi club → Logros incorpora contenido de historia editable por el staff (sin juego generado), recompensa por mes UTC, ranking y movimientos manuales de 1..10 puntos. Restar exige motivo y permite avisar en la aplicación a los tutores vinculados. Los puntos no sustituyen XP ni borran historial. **Más → Gamificación de mi familia** permite el acceso familiar sin club propio. Una cuenta ATHLETE sin ficha propia ve únicamente este módulo familiar, nunca funcionalidades deportivas de otro atleta.

Los tutores verifican su cuenta mediante email registrado y enlace de consentimiento real; no se crea un rol PARENT ni se vincula por email automáticamente. El servidor limita perfiles, mensajes y puntos por club/vínculo vigente. Las pruebas específicas son `node --test tests\gamification-program.test.cjs`. Contrato, límites y esquema idempotente: [docs de gamificación](..\docs\gamification.md). No requiere permisos nativos nuevos; sí requiere aplicar el schema, publicar la API y distribuir una app actualizada.

## Móvil/tablet y reloj compartido

El acceso usa scroll y tarjeta limitada a 520 px; la pantalla de entrenamiento respeta áreas seguras, limita contenido a 1000 px y reduce márgenes y texto de PPM en móvil pequeño. Los controles se ajustan al espacio disponible.

Las sesiones iniciadas desde el ordenador se detectan cada segundo y abren el entrenamiento del propio atleta, conservando BLE y sus intentos. Los bloques remotos y el Tabata se adoptan también durante una sesión abierta. El reloj compartido aparece debajo de las pulsaciones; Iniciar, Pausar/Reanudar, Siguiente y Reiniciar envían comandos a `trainings/timer`. Los errores se muestran y nunca se simula un inicio local si falla el servidor. Los relojes libres siguen siendo locales y no cierran sesiones.

`training_timer_states` y `tkd_save_training_timers` son prerrequisitos en `deploy\supabase-schema.sql`; sin ellos se muestra aviso de infraestructura. Sondeos y transmisiones cada segundo no garantizan latencia de un segundo ni sustituyen una prueba con pulsera física. Las pruebas `tests\synchronized-training.test.cjs` cubren adopción, desfase de reloj y adaptación de cuatro tamaños; la latencia inferior a 1,5 s se verifica únicamente con el backend simulado local.

### Popups de puntos equivalentes a la web

Clase → alumnos → ±1…10 → resumen → confirmación utiliza un único contenedor nativo, sin modales superpuestos. Cada pulsación conserva el popup y actualiza alumno/lote; cerrar conserva el borrador. El envío bloquea dobles toques y reintenta con el mismo UUID si falla. Tras confirmar se limpia el lote sin perder la clase, incluso si falla el refresco posterior. «Logros y consentimiento» desplaza al perfil del alumno. Pruebas: `node --test tests\gamification-program.test.cjs tests\gamification-classes-ui.test.cjs`. Véanse [equivalencia funcional y límites visuales nativos](..\docs\gamification.md); no se afirma identidad píxel a píxel ni validación en dispositivo físico.
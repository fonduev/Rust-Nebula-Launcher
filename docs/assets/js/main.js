/* Nebula Launcher — nebuladevstudios.com
 * Zero external dependencies. Zero ads, zero analytics, zero tracking cookies.
 * Bilingual dictionary (ES / EN), showcase tabs, FAQ accordion, mobile menu,
 * and live GitHub Releases lookup with clean fallback.
 */

(function () {
  "use strict";

  var LANG_KEY = "nebula_lang";
  var GITHUB_LATEST_API =
    "https://api.github.com/repos/fonduev/Rust-Nebula-Launcher/releases/latest";
  var GITHUB_RELEASES_URL =
    "https://github.com/fonduev/Rust-Nebula-Launcher/releases";

  var I18N = {
    es: {
      "skip": "Saltar al contenido",
      "nav.home": "Inicio",
      "nav.features": "Funciones",
      "nav.download": "Descargar",
      "nav.faq": "FAQ",
      "nav.github": "GitHub",
      "nav.terms": "Términos y EULA",
      "nav.privacy": "Privacidad",
      "nav.menu_aria": "Abrir menú",
      "nav.lang_label": "Idioma",

      "footer.disclaimer": "No es un producto oficial de Minecraft. No está aprobado ni asociado con Mojang ni Microsoft.",
      "footer.col_product": "Producto",
      "footer.col_legal": "Legal y soporte",
      "footer.source": "Código fuente",
      "footer.issues": "GitHub Issues",
      "footer.bottom_left": "© 2026 Nebula Launcher · nebuladevstudios.com",
      "footer.bottom_right": "Distribución directa desde GitHub Releases · Sin telemetría ni anuncios",

      "title.index": "Nebula Launcher — Launcher de Minecraft nativo en Rust y Tauri",
      "desc.index": "Launcher independiente de Minecraft construido en Rust y Tauri 2: arranque instantáneo, menor consumo de RAM, instancias aisladas, OAuth 2.0 + PKCE con DPAPI y código abierto.",
      "title.features": "Funciones — Nebula Launcher",
      "desc.features": "Todas las funciones de Nebula Launcher: instancias aisladas, Modrinth, analizador de crashes, Java Adoptium Temurin, mundos, servidores, Armario 3D y estadísticas.",
      "title.download": "Descargar — Nebula Launcher para Windows",
      "desc.download": "Descarga oficial directa de Nebula Launcher para Windows 10/11 64-bit con verificación SHA-256 desde GitHub Releases.",
      "title.faq": "Preguntas frecuentes (FAQ) — Nebula Launcher",
      "desc.faq": "Preguntas frecuentes sobre licencia oficial de Minecraft, seguridad OAuth 2.0 + PKCE, aislamiento de .minecraft, actualizaciones y soporte.",
      "title.terms": "Términos de Servicio y EULA — Nebula Launcher",
      "desc.terms": "Términos de Servicio de Nebula Launcher, referencia al EULA de Minecraft y aviso de marca de Mojang y Microsoft.",
      "title.privacy": "Política de Privacidad — Nebula Launcher",
      "desc.privacy": "Política de privacidad honesta de Nebula Launcher: OAuth PKCE y DPAPI local, cuenta Nebula opcional en Supabase, cero telemetría, cero anuncios y cero venta de datos.",

      "idx.hero.eyebrow": "Rust · Tauri 2 · Windows 10/11",
      "idx.hero.h1": "Un launcher de Minecraft nativo, rápido y transparente.",
      "idx.hero.lead": "Nebula Launcher sustituye Electron por un núcleo nativo en Rust y Tauri 2: arranque ágil, menor uso de RAM en reposo e instancias 100% aisladas que nunca tocan tu carpeta .minecraft original.",
      "idx.hero.cta_dl": "Descargar para Windows",
      "idx.hero.cta_gh": "Ver código en GitHub",
      "idx.hero.note": "<strong>Autenticación oficial Microsoft:</strong> requiere una cuenta Microsoft con Minecraft adquirido. El flujo OAuth 2.0 + PKCE está implementado y en espera de aprobación por parte de Mojang.",
      "idx.hero.cap_l": "Captura real en Windows (Rust + Tauri 2)",
      "idx.hero.cap_r": "Panorama de la versión activa",
      "idx.hero.img_alt": "Vista principal de Nebula Launcher con panorama de Minecraft 1.21.1, visor de skin 3D y accesos rápidos.",

      "idx.m1.v": "Rust + Tauri 2",
      "idx.m1.l": "Backend nativo sin Chromium ni Node empaquetado.",
      "idx.m2.v": "6 loaders",
      "idx.m2.l": "Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine.",
      "idx.m3.v": "SHA-256",
      "idx.m3.l": "Descargas de Java y binarios verificadas por hash.",
      "idx.m4.v": "Adoptium",
      "idx.m4.l": "Detección y descarga automática de Temurin 8/17/21/25.",
      "idx.m5.v": "Código abierto",
      "idx.m5.l": "Auditable y distribuido directo desde GitHub.",

      "idx.sc.eyebrow": "Interfaz real",
      "idx.sc.h2": "Conoce cada vista del launcher",
      "idx.sc.p": "Capturas obtenidas directamente de la compilación de escritorio actual en Windows.",
      "idx.sc.t1": "Inicio y panoramas",
      "idx.sc.t2": "Instancias y Modrinth",
      "idx.sc.t3": "Armario 3D + Editor 2D",
      "idx.sc.t4": "Estadísticas y diagnóstico",

      "idx.sc.p1.tag": "Inicio",
      "idx.sc.p1.h3": "Panoramas reales por versión y acceso directo",
      "idx.sc.p1.p": "El fondo se adapta al panorama extraído de la versión seleccionada o al banner personalizado del modpack.",
      "idx.sc.p1.li1": "Recomendador automático de RAM según la memoria del equipo.",
      "idx.sc.p1.li2": "Accesos rápidos a Mundos, Capturas y <code>options.txt</code>.",
      "idx.sc.p1.li3": "Visor 3D de skin en vivo con controles de animación.",

      "idx.sc.p2.tag": "Instancias",
      "idx.sc.p2.h3": "Entornos 100% aislados sin tocar .minecraft",
      "idx.sc.p2.p": "Organiza Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine en carpetas separadas con sus propios mods y mundos.",
      "idx.sc.p2.li1": "Explorador integrado de Modrinth con selector de versiones.",
      "idx.sc.p2.li2": "Cuarentena de mods y exportación ZIP validada contra rutas inseguras.",
      "idx.sc.p2.li3": "Runtime de Java configurable de forma independiente por instancia.",

      "idx.sc.p3.tag": "Armario 3D",
      "idx.sc.p3.h3": "Personalización visual y editor píxel a píxel",
      "idx.sc.p3.p": "Carga skins 64×64 o 64×32, combina capas de ropa en Canvas 2D y edita cada zona del cuerpo con vista previa 3D.",
      "idx.sc.p3.li1": "Pincel, borrador, bote de relleno por zona, cuentagotas y zoom.",
      "idx.sc.p3.li2": "Historial deshacer/rehacer y visibilidad por capa corporal.",
      "idx.sc.p3.li3": "Subida directa al perfil oficial de Mojang con cuenta Microsoft verificada.",

      "idx.sc.p4.tag": "Diagnóstico",
      "idx.sc.p4.h3": "Métricas locales y analizador de crashes",
      "idx.sc.p4.p": "Revisa CPU, GPU, RAM y actividad de 7 días sin enviar telemetría ni estadísticas fuera de tu equipo.",
      "idx.sc.p4.li1": "Clasificación de crashes (OpenGL/GPU, RAM o conflicto de mods).",
      "idx.sc.p4.li2": "Limpiador con vista previa que nunca toca <code>saves/</code>, <code>mods/</code> ni <code>config/</code>.",
      "idx.sc.p4.li3": "Lectura nativa de hardware en tiempo real mediante <code>sysinfo</code>.",

      "idx.sec.eyebrow": "Seguridad y Autenticación Microsoft",
      "idx.sec.h2": "OAuth 2.0 + PKCE en tu navegador y cifrado local DPAPI",
      "idx.sec.p": "Nebula Launcher nunca solicita ni almacena tu contraseña de Microsoft, y jamás envía tokens de Microsoft a servidores de terceros.",
      "idx.sec.s1.h3": "Navegador del sistema",
      "idx.sec.s1.p": "Se abre la página oficial de Microsoft (<code>login.microsoftonline.com/consumers/oauth2/v2.0</code>) con reto criptográfico PKCE S256.",
      "idx.sec.s2.h3": "Callback en loopback local",
      "idx.sec.s2.p": "Un servidor HTTP temporal en <code>localhost</code> (dual-stack IPv4/IPv6) captura el código de autorización con validación de <code>state</code>.",
      "idx.sec.s3.h3": "Cifrado Windows DPAPI",
      "idx.sec.s3.p": "Los tokens se cifran localmente con <code>CryptProtectData</code> en <code>vault/*.dpapi</code>, vinculados únicamente a tu usuario de Windows.",
      "idx.sec.s4.h3": "Verificación de licencia",
      "idx.sec.s4.p": "El juego solo se habilita en compilaciones oficiales tras verificar que la cuenta Microsoft posee Minecraft Java Edition.",

      "idx.sec.c1.h3": "Cero contraseñas dentro del launcher",
      "idx.sec.c1.p": "No existen WebViews embebidas ni formularios propios para Microsoft. Toda la autenticación ocurre directamente en tu navegador habitual.",
      "idx.sec.c2.h3": "Cero envío de tokens a terceros",
      "idx.sec.c2.p": "El intercambio OAuth, Xbox Live, XSTS y Minecraft Services se realiza directo desde tu PC contra los endpoints oficiales de Microsoft y Mojang.",
      "idx.sec.c3.h3": "Nebula Account es solo opcional",
      "idx.sec.c3.p": "Ofrece únicamente funciones complementarias de perfil, amigos y chat. No sustituye tu cuenta de Microsoft ni se comparte ningún token de Microsoft con Supabase.",

      "idx.arch.eyebrow": "Arquitectura",
      "idx.arch.h2": "Por qué Rust + Tauri 2 en lugar de Electron",
      "idx.arch.p": "La versión anterior usaba Electron. Reescribir el núcleo en Rust redujo peso, consumo en reposo y mejoró el manejo seguro de archivos y credenciales.",
      "idx.arch.old.h3": "Anterior (Electron)",
      "idx.arch.old.li1": "Empaquetaba Chromium completo y Node.js en el instalador.",
      "idx.arch.old.li2": "Mayor uso de RAM mientras Minecraft estaba en ejecución.",
      "idx.arch.old.li3": "Credenciales guardadas históricamente en JSON plano.",
      "idx.arch.old.li4": "Descargas y descompresión en el proceso principal de JS.",
      "idx.arch.new.h3": "Actual (Rust + Tauri 2)",
      "idx.arch.new.li1": "Instalador NSIS ligero (~5–6 MiB) sobre WebView2 del sistema.",
      "idx.arch.new.li2": "Cifrado obligatorio con Windows DPAPI y omisión de secretos planos.",
      "idx.arch.new.li3": "Descargas concurrentes verificadas por SHA-1 / SHA-256.",
      "idx.arch.new.li4": "Descompresión protegida contra <em>zip-slip</em> y rutas absolutas.",

      "idx.cta.h2": "Descarga oficial y transparente",
      "idx.cta.p": "Instalador NSIS directo de GitHub Releases con suma SHA-256 verificable y desinstalador estándar de Windows.",
      "idx.cta.btn1": "Ir a descargas",
      "idx.cta.btn2": "Explorar funciones",

      /* features.html */
      "feat.hero.eyebrow": "Funciones completas",
      "feat.hero.h1": "Herramientas nativas para cada parte de Minecraft.",
      "feat.hero.p": "Todo funciona aislado por instancia y con validación estricta en Rust para cuidar tus partidas, mods y credenciales.",
      "feat.r1.tag": "Instancias",
      "feat.r1.h2": "Instancias aisladas para 6 loaders",
      "feat.r1.p": "Gestiona Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine sin sobrescribir tu carpeta <code>.minecraft</code> original.",
      "feat.r1.li1": "Icono, banner y descripción personalizables por perfil.",
      "feat.r1.li2": "Cuarentena de mods (<code>mods/.quarantine/</code>) para restaurar o eliminar.",
      "feat.r1.li3": "Pack FPS opcional (Sodium, Lithium, FerriteCore, EntityCulling) para Fabric.",
      "feat.r1.li4": "Exportación ZIP segura y código para compartir modpacks.",
      "feat.r2.tag": "Modrinth",
      "feat.r2.h2": "Explorador integrado con selector de versión",
      "feat.r2.p": "Busca modpacks, mods, texturas y shaders filtrando por versión y loader, con opción de cancelar descargas en curso.",
      "feat.r2.li1": "Verificación de hashes de integridad antes de instalar.",
      "feat.r2.li2": "Importación local de archivos <code>.mrpack</code> y <code>.zip</code> validada.",
      "feat.r2.li3": "Sin claves API incrustadas en el binario.",
      "feat.r3.tag": "Armario 3D",
      "feat.r3.h2": "Visor 3D, compositor de ropa y editor píxel a píxel",
      "feat.r3.p": "Personaliza skins 64×64 o 64×32 arrastrando un PNG o pintando directamente sobre el lienzo con vista previa 3D inmediata.",
      "feat.r3.li1": "Pincel, borrador, relleno delimitado por parte, cuentagotas y zoom.",
      "feat.r3.li2": "Deshacer/rehacer (<code>Ctrl+Z</code> / <code>Ctrl+Y</code>) y visibilidad por capa.",
      "feat.r3.li3": "Subida al perfil oficial de Mojang con cuenta Microsoft verificada.",
      "feat.r4.tag": "Mundos y servidores",
      "feat.r4.h2": "Gestión NBT, backups ZIP y ping SLP",
      "feat.r4.p": "Administra <code>level.dat</code>, respaldos de mundos, <code>options.txt</code>, galería de capturas y <code>servers.dat</code> por instancia.",
      "feat.r4.li1": "Escritura atómica de <code>servers.dat</code> con copia <code>.bak</code>.",
      "feat.r4.li2": "Ping SLP por TCP para consultar estado, jugadores y versión.",
      "feat.r4.li3": "Galería con búsqueda multi-instancia y lightbox con zoom/rotación.",
      "feat.r5.tag": "Estadísticas y crashes",
      "feat.r5.h2": "Hardware en vivo, historial local y limpiador seguro",
      "feat.r5.p": "Consulta CPU, GPU, RAM, espacio en disco por instancia y sesiones recientes almacenadas exclusivamente en tu equipo.",
      "feat.r5.li1": "Analizador automático de crashes (OpenGL/GPU, RAM y conflictos de mods).",
      "feat.r5.li2": "Vista previa exacta antes de borrar temporales o cachés.",
      "feat.r5.li3": "Nunca elimina <code>saves/</code>, <code>mods/</code> ni <code>config/</code>.",
      "feat.r6.tag": "Java y Ajustes",
      "feat.r6.h2": "Java Adoptium Temurin y consentimiento explícito",
      "feat.r6.p": "El launcher detecta tus instalaciones de Java, recomienda RAM según tu equipo y respeta tus ajustes del sistema.",
      "feat.r6.li1": "Descarga bajo demanda de Temurin 8, 17, 21 y 25 con SHA-256.",
      "feat.r6.li2": "Preferencia GPU de alto rendimiento desactivada por defecto (opt-in).",
      "feat.r6.li3": "Compatibilidad Mesa3D opcional con botones Desactivar y Desinstalar.",
      "feat.extra.eyebrow": "Complementos opcionales",
      "feat.extra.h2": "Funciones sociales y utilidades de escritorio",
      "feat.e1.h3": "Social opcional (Nebula Account)",
      "feat.e1.p": "Añade amigos por nombre de usuario, mira presencia en línea y chatea en tiempo real mediante Supabase Realtime. Totalmente opcional.",
      "feat.e2.h3": "Bandeja e instancia única",
      "feat.e2.p": "Evita duplicar ventanas, soporta <code>--launch-instance</code> y pregunta si deseas minimizar a la bandeja o cerrar.",
      "feat.e3.h3": "Presets JVM y modo rendimiento",
      "feat.e3.p": "Incluye presets de 1 clic (Aikar's Flags, ZGC, Reset) y un modo rendimiento que sustituye el fondo animado por imagen estática.",
      "feat.cta.h2": "¿Listo para instalarlo?",
      "feat.cta.p": "Descarga el binario oficial desde GitHub Releases y verifica su SHA-256.",
      "feat.cta.btn": "Ir a descargas",

      /* download.html */
      "dl.hero.eyebrow": "Descarga verificada",
      "dl.hero.h1": "Descargar Nebula Launcher para Windows",
      "dl.hero.p": "Obtenemos los datos de la última versión directamente desde GitHub Releases. Sin instaladores de terceros, sin software adicional y con hash SHA-256 verificable.",
      "dl.status.loading": "Consultando GitHub Releases…",
      "dl.status.live": "Release pública disponible",
      "dl.status.fallback": "Ver releases en GitHub",
      "dl.box.title": "Nebula Launcher (NSIS x64)",
      "dl.box.desc": "Instalador oficial para Windows 10 y Windows 11 de 64 bits. Revisa nuestros <a href=\"terms.html\">Términos y EULA</a> y la <a href=\"privacy.html\">Política de Privacidad</a>.",
      "dl.meta.ver": "Versión",
      "dl.meta.date": "Publicación",
      "dl.meta.size": "Tamaño",
      "dl.btn.primary_fallback": "Ver releases en GitHub",
      "dl.btn.checksum": "Descargar SHA256SUMS.txt",
      "dl.btn.changelog": "Ver Changelog",
      "dl.t1": "<strong>Distribución directa:</strong> servido únicamente desde <code>github.com/fonduev/Rust-Nebula-Launcher/releases</code>.",
      "dl.t2": "<strong>Sin software adicional:</strong> cero anuncios, extensiones, barras ni utilidades empaquetadas.",
      "dl.t3": "<strong>Respeto al Registro:</strong> el ajuste de GPU viene desactivado por defecto y solo se escribe si lo activas en Ajustes.",
      "dl.t4": "<strong>Desinstalación limpia:</strong> usa el desinstalador estándar NSIS en <em>Configuración de Windows → Aplicaciones</em>.",
      "dl.c1.h3": "Requisitos del sistema",
      "dl.c1.li1": "Windows 10 o Windows 11 (64 bits).",
      "dl.c1.li2": "Microsoft Edge WebView2 (incluido en Windows 11).",
      "dl.c1.li3": "4 GB de RAM mínimo (8 GB+ recomendados con mods).",
      "dl.c1.li4": "Cuenta oficial de Microsoft con Minecraft adquirido.",
      "dl.c2.h3": "Verificar integridad (SHA-256)",
      "dl.c2.p": "Descarga <code>SHA256SUMS.txt</code> junto con el instalador y ejecuta en PowerShell:",
      "dl.c3.h3": "Instalación y desinstalación",
      "dl.c3.li1": "Ejecuta el instalador NSIS y elige tu carpeta.",
      "dl.c3.li2": "Java (Adoptium Temurin) se puede descargar desde el propio launcher.",
      "dl.c3.li3": "Para desinstalar: Configuración → Aplicaciones → Nebula Launcher → Desinstalar.",
      "dl.note": "<strong>Nota sobre Windows SmartScreen:</strong> al ser un proyecto independiente en fase inicial, el instalador aún no cuenta con certificado EV de firma comercial. Puedes auditar el código completo y la compilación automática en GitHub Actions.",

      /* faq.html */
      "faq.hero.eyebrow": "Ayuda y seguridad",
      "faq.hero.h1": "Preguntas frecuentes",
      "faq.hero.p": "Respuestas directas sobre licencias oficiales, inicio de sesión con Microsoft, aislamiento de archivos, actualizaciones y soporte.",
      "faq.q1": "¿Necesito tener Minecraft comprado?",
      "faq.a1": "Sí, siempre. Para jugar a Minecraft necesitas una cuenta oficial de Microsoft con Minecraft Java Edition adquirido y cumplir el <a href=\"https://www.minecraft.net/es-es/eula\" target=\"_blank\" rel=\"noopener\">Acuerdo de Licencia de Usuario Final (EULA)</a> de Mojang Studios. En compilaciones de producción, el launcher exige licencia verificada.",
      "faq.q2": "¿Es seguro iniciar sesión con Microsoft?",
      "faq.a2": "Sí. Nebula Launcher usa el flujo oficial <strong>OAuth 2.0 + PKCE</strong> abriendo tu navegador del sistema (nunca una ventana embebida). No ve ni guarda tu contraseña, recibe el código en un servidor temporal de <code>localhost</code> y cifra los tokens localmente con Windows DPAPI (<code>vault/*.dpapi</code>). Ningún token de Microsoft se envía a servidores de terceros.",
      "faq.q3": "¿Por qué el login de Microsoft está pendiente de aprobación?",
      "faq.a3": "El flujo OAuth 2.0 + PKCE, Xbox Live y XSTS ya está implementado y probado. El acceso final a Minecraft Services permanece pendiente de que Mojang apruebe el registro oficial de la aplicación.",
      "faq.q4": "¿Toca mi carpeta .minecraft original?",
      "faq.a4": "No. Todas las instancias, mods, configuraciones, mundos y capturas se almacenan en una carpeta aislada independiente, dejando tu <code>%APPDATA%/.minecraft</code> intacta.",
      "faq.q5": "¿Qué es Nebula Account?",
      "faq.a5": "Es un perfil complementario opcional alojado en Supabase para funciones sociales (amigos, presencia en línea, chat) y personalización de perfil. No sustituye tu cuenta oficial de Microsoft ni se usa para el login de Minecraft.",
      "faq.q6": "¿Cómo se actualiza el launcher?",
      "faq.a6": "El launcher consulta la API pública de GitHub Releases para avisarte cuando existe una versión más reciente. Nunca instala actualizaciones silenciosas ni modifica el sistema sin que tú lo ejecutes.",
      "faq.q7": "¿Cómo desinstalo Nebula Launcher?",
      "faq.a7": "Abre <strong>Configuración de Windows → Aplicaciones → Aplicaciones instaladas</strong>, busca <strong>Nebula Launcher</strong> y pulsa <strong>Desinstalar</strong>. Se ejecuta el desinstalador estándar NSIS.",
      "faq.q8": "¿Cómo reportar un error o pedir soporte?",
      "faq.a8": "Abre un reporte en <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> indicando tu versión de Windows, versión de Minecraft/loader y el fragmento relevante del log (sin compartir correos ni tokens).",

      /* terms.html */
      "terms.hero.eyebrow": "Documentación legal",
      "terms.hero.h1": "Términos de Servicio y EULA",
      "terms.hero.p": "Última actualización: 29 de diciembre de 2026. Aplicable a Nebula Launcher y nebuladevstudios.com.",
      "terms.toc.title": "Contenido",
      "terms.toc.1": "Aviso de marca",
      "terms.toc.2": "Licencia y EULA",
      "terms.toc.3": "Cuentas y acceso",
      "terms.toc.4": "Uso aceptable",
      "terms.toc.5": "Garantías y soporte",
      "terms.callout": "<strong>No es un producto oficial de Minecraft. No está aprobado ni asociado con Mojang ni Microsoft.</strong> Minecraft es una marca registrada de Mojang Studios. Para comprar el juego oficialmente visita <a href=\"https://www.minecraft.net/\" target=\"_blank\" rel=\"noopener\">minecraft.net</a>.",
      "terms.s1.h2": "1. Licencia oficial de Minecraft y EULA",
      "terms.s1.p1": "El uso de Nebula Launcher para ejecutar Minecraft requiere una licencia oficial de Minecraft Java Edition y el cumplimiento estricto del <a href=\"https://www.minecraft.net/es-es/eula\" target=\"_blank\" rel=\"noopener\">Acuerdo de Licencia de Usuario Final (EULA)</a> de Mojang Studios.",
      "terms.s1.p2": "Nebula Launcher no redistribuye archivos propietarios del juego: cuando el usuario posee una licencia verificada, los descarga directamente desde los servidores oficiales de Mojang y Microsoft.",
      "terms.s2.h2": "2. Cuenta Microsoft y Nebula Account",
      "terms.s2.li1": "<strong>Cuenta Microsoft (obligatoria para jugar en producción):</strong> autenticada vía OAuth 2.0 + PKCE en el navegador del sistema con tokens cifrados localmente en Windows DPAPI.",
      "terms.s2.li2": "<strong>Nebula Account (opcional):</strong> perfil complementario alojado en Supabase para personalización de perfil, amigos y chat en tiempo real. No sustituye la licencia oficial de Minecraft ni otorga acceso a servidores oficiales.",
      "terms.s3.h2": "3. Uso aceptable",
      "terms.s3.p": "Al utilizar el software o los servicios opcionales te comprometes a no:",
      "terms.s3.li1": "Suplantar identidades ni intentar eludir controles de autenticación o licencia.",
      "terms.s3.li2": "Abusar de las APIs externas consultadas (Microsoft, Mojang, Modrinth, GitHub, Supabase, <code>bytebin.lucko.me</code> o <code>catbox.moe</code>).",
      "terms.s3.li3": "Distribuir malware, contenido ilegal o material abusivo en el chat o perfiles opcionales.",
      "terms.s3.p2": "Las cuentas Nebula opcionales que infrinjan estas normas podrán suspenderse o eliminarse.",
      "terms.s4.h2": "4. Garantías, sistema y copias de seguridad",
      "terms.s4.p1": "El software se proporciona &ldquo;tal cual&rdquo;, sin garantías explícitas ni implícitas. Eres responsable de respaldar tus mundos y ajustes antes de instalar mods o cambiar de versión.",
      "terms.s4.p2": "Nebula Launcher no modifica preferencias del Registro de Windows sin activación explícita del usuario en Ajustes. Para soporte o reportes, visita <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a>.",

      /* privacy.html */
      "priv.hero.eyebrow": "Privacidad",
      "priv.hero.h1": "Política de Privacidad",
      "priv.hero.p": "Última actualización: 29 de diciembre de 2026. Sin telemetría, sin venta de datos, sin anuncios y sin cookies de rastreo.",
      "priv.toc.title": "Contenido",
      "priv.toc.1": "Compromiso",
      "priv.toc.2": "Datos locales y DPAPI",
      "priv.toc.3": "Nebula Account (Supabase)",
      "priv.toc.4": "Servicios externos",
      "priv.toc.5": "Sitio web",
      "priv.toc.6": "Eliminación y contacto",
      "priv.callout": "<strong>Cero telemetría, cero venta de datos, cero anuncios.</strong> Nebula Launcher no recopila estadísticas de partidas, identificadores de equipo ni rastrea tu navegación.",
      "priv.s1.h2": "1. Autenticación Microsoft y almacenamiento local",
      "priv.s1.p": "El inicio de sesión con Microsoft se realiza en tu navegador predeterminado mediante OAuth 2.0 + PKCE. El launcher nunca recibe tu contraseña ni envía tokens de Microsoft a servidores propios ni de terceros. Todos los datos del launcher residen únicamente en tu equipo:",
      "priv.s1.li1": "<code>vault/*.dpapi</code>: tokens de sesión cifrados exclusivamente con Windows DPAPI (<code>CryptProtectData</code>).",
      "priv.s1.li2": "<code>config.json</code>: preferencias locales (RAM, flags JVM, idioma y opción explícita de GPU).",
      "priv.s1.li3": "<code>accounts.json</code> y <code>stats.json</code>: metadatos no sensibles e historial local de sesiones.",
      "priv.s2.h2": "2. Nebula Account opcional (Supabase)",
      "priv.s2.p": "Solo si decides crear una Nebula Account opcional (perfil complementario y funciones sociales), se almacenan en Supabase (usando únicamente la <em>publishable key</em>):",
      "priv.s2.li1": "Correo electrónico de acceso y nombre de perfil elegido.",
      "priv.s2.li2": "Imagen de skin si decides subir una al almacenamiento de perfil.",
      "priv.s2.li3": "Lista de amistades, mensajes de texto directo y estado en línea temporal en la pestaña Social.",
      "priv.s3.h2": "3. APIs externas consultadas bajo demanda",
      "priv.s3.li1": "<strong>Microsoft y Mojang:</strong> autenticación oficial OAuth 2.0 + PKCE, descarga del juego y consulta de skins públicas.",
      "priv.s3.li2": "<strong>Modrinth API:</strong> búsqueda y descarga de modpacks, mods, texturas y shaders.",
      "priv.s3.li3": "<strong>GitHub Releases / Adoptium:</strong> comprobación de actualizaciones del launcher y descarga bajo demanda de Java Temurin.",
      "priv.s3.li4": "<strong>bytebin.lucko.me y catbox.moe:</strong> únicamente si el usuario pulsa compartir un modpack o subir una captura.",
      "priv.s4.h2": "4. Almacenamiento en este sitio web",
      "priv.s4.p": "<strong>nebuladevstudios.com no utiliza cookies de rastreo, ni analítica, ni scripts publicitarios.</strong> El único dato guardado en tu navegador es la clave <code>nebula_lang</code> en <code>localStorage</code> cuando eliges idioma español o inglés.",
      "priv.s5.h2": "5. Eliminación de datos y contacto",
      "priv.s5.p": "Puedes borrar tus datos locales y bóveda DPAPI en cualquier momento desde tu equipo o desinstalando el programa. Para solicitar la eliminación de una cuenta Nebula opcional en Supabase o hacer consultas de privacidad, abre un issue en <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> (sin incluir contraseñas ni tokens)."
    },

    en: {
      "skip": "Skip to content",
      "nav.home": "Home",
      "nav.features": "Features",
      "nav.download": "Download",
      "nav.faq": "FAQ",
      "nav.github": "GitHub",
      "nav.terms": "Terms & EULA",
      "nav.privacy": "Privacy",
      "nav.menu_aria": "Open menu",
      "nav.lang_label": "Language",

      "footer.disclaimer": "NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.",
      "footer.col_product": "Product",
      "footer.col_legal": "Legal & Support",
      "footer.source": "Source Code",
      "footer.issues": "GitHub Issues",
      "footer.bottom_left": "© 2026 Nebula Launcher · nebuladevstudios.com",
      "footer.bottom_right": "Direct distribution from GitHub Releases · Zero telemetry, zero ads",

      "title.index": "Nebula Launcher — Native Rust & Tauri Minecraft Launcher",
      "desc.index": "Independent Minecraft launcher built with Rust and Tauri 2: instant startup, low RAM usage, fully isolated instances, Microsoft OAuth 2.0 + PKCE with DPAPI, and open source.",
      "title.features": "Features — Nebula Launcher",
      "desc.features": "Full breakdown of Nebula Launcher: isolated instances, Modrinth browser, crash analyzer, Adoptium Temurin Java, worlds, servers, 3D Wardrobe, and local stats.",
      "title.download": "Download — Nebula Launcher for Windows",
      "desc.download": "Direct official download for Nebula Launcher on Windows 10/11 64-bit with SHA-256 verification from GitHub Releases.",
      "title.faq": "FAQ — Nebula Launcher",
      "desc.faq": "Frequently asked questions about Minecraft license requirements, Microsoft OAuth security, .minecraft isolation, updates, and support.",
      "title.terms": "Terms of Service & EULA — Nebula Launcher",
      "desc.terms": "Nebula Launcher Terms of Service, Minecraft EULA compliance notice, and Mojang/Microsoft trademark disclaimer.",
      "title.privacy": "Privacy Policy — Nebula Launcher",
      "desc.privacy": "Honest privacy policy for Nebula Launcher: local OAuth PKCE/DPAPI, optional Nebula Account in Supabase, zero telemetry, zero ads, and zero data selling.",

      "idx.hero.eyebrow": "Rust · Tauri 2 · Windows 10/11",
      "idx.hero.h1": "A native, fast, and transparent Minecraft launcher.",
      "idx.hero.lead": "Nebula Launcher replaces Electron with a native Rust and Tauri 2 core: rapid startup, lower idle memory footprint, and 100% isolated instances that never touch your original .minecraft folder.",
      "idx.hero.cta_dl": "Download for Windows",
      "idx.hero.cta_gh": "View source on GitHub",
      "idx.hero.note": "<strong>Official Microsoft authentication:</strong> requires a Microsoft account that owns Minecraft. OAuth 2.0 + PKCE is fully implemented and awaiting Mojang app review approval.",
      "idx.hero.cap_l": "Actual Windows build capture (Rust + Tauri 2)",
      "idx.hero.cap_r": "Active version panorama",
      "idx.hero.img_alt": "Nebula Launcher main view showing the Minecraft 1.21.1 panorama, 3D skin viewer, and quick links.",

      "idx.m1.v": "Rust + Tauri 2",
      "idx.m1.l": "Native backend with no bundled Chromium or Node.",
      "idx.m2.v": "6 loaders",
      "idx.m2.l": "Vanilla, Fabric, Quilt, Forge, NeoForge, and OptiFine.",
      "idx.m3.v": "SHA-256",
      "idx.m3.l": "Java and release downloads verified by hash.",
      "idx.m4.v": "Adoptium",
      "idx.m4.l": "Automatic Temurin 8/17/21/25 detection and install.",
      "idx.m5.v": "Open source",
      "idx.m5.l": "Fully auditable and served from GitHub Releases.",

      "idx.sc.eyebrow": "Real interface",
      "idx.sc.h2": "Explore every view of the launcher",
      "idx.sc.p": "All screenshots come directly from the current Windows desktop build.",
      "idx.sc.t1": "Home & Panoramas",
      "idx.sc.t2": "Instances & Modrinth",
      "idx.sc.t3": "3D Wardrobe + 2D Editor",
      "idx.sc.t4": "Stats & Diagnostics",

      "idx.sc.p1.tag": "Home",
      "idx.sc.p1.h3": "Real per-version panoramas and quick access",
      "idx.sc.p1.p": "The backdrop adapts to the panorama extracted from the selected version or your modpack's custom banner.",
      "idx.sc.p1.li1": "Smart RAM recommender based on your system memory.",
      "idx.sc.p1.li2": "One-click shortcuts to Worlds, Screenshots, and <code>options.txt</code>.",
      "idx.sc.p1.li3": "Live 3D skin preview with animation controls.",

      "idx.sc.p2.tag": "Instances",
      "idx.sc.p2.h3": "100% isolated folders away from .minecraft",
      "idx.sc.p2.p": "Organize Vanilla, Fabric, Quilt, Forge, NeoForge, and OptiFine separately with independent mods and worlds.",
      "idx.sc.p2.li1": "Built-in Modrinth browser with version picker.",
      "idx.sc.p2.li2": "Mod quarantine and ZIP exports protected against unsafe paths.",
      "idx.sc.p2.li3": "Per-instance Java runtime override when needed.",

      "idx.sc.p3.tag": "3D Wardrobe",
      "idx.sc.p3.h3": "Custom styling and pixel-by-pixel editor",
      "idx.sc.p3.p": "Load 64×64 or 64×32 skins, layer outfits in Canvas 2D, and paint each body part with live 3D preview.",
      "idx.sc.p3.li1": "Brush, eraser, region-bounded fill bucket, eyedropper, and zoom.",
      "idx.sc.p3.li2": "Undo/redo history and per-body-part visibility toggles.",
      "idx.sc.p3.li3": "Direct upload to your official Mojang profile with a verified Microsoft account.",

      "idx.sc.p4.tag": "Diagnostics",
      "idx.sc.p4.h3": "Local metrics and automatic crash analyzer",
      "idx.sc.p4.p": "Monitor CPU, GPU, RAM, and 7-day playtime with zero telemetry sent off your device.",
      "idx.sc.p4.li1": "Classifies crashes (OpenGL/GPU, RAM, or mod conflicts).",
      "idx.sc.p4.li2": "Preview-first cleaner that never touches <code>saves/</code>, <code>mods/</code>, or <code>config/</code>.",
      "idx.sc.p4.li3": "Native real-time hardware reading via <code>sysinfo</code>.",

      "idx.sec.eyebrow": "Security & Microsoft Authentication",
      "idx.sec.h2": "Browser-based OAuth 2.0 + PKCE and local DPAPI encryption",
      "idx.sec.p": "Nebula Launcher never asks for or stores your Microsoft password, and never sends Microsoft tokens to any third-party server.",
      "idx.sec.s1.h3": "System Browser",
      "idx.sec.s1.p": "Opens Microsoft's official login endpoint (<code>login.microsoftonline.com/consumers/oauth2/v2.0</code>) using a PKCE S256 challenge.",
      "idx.sec.s2.h3": "Local Loopback Callback",
      "idx.sec.s2.p": "A temporary dual-stack <code>localhost</code> server (IPv4/IPv6) captures the authorization code and validates <code>state</code>.",
      "idx.sec.s3.h3": "Windows DPAPI Vault",
      "idx.sec.s3.p": "Tokens are encrypted locally with <code>CryptProtectData</code> into <code>vault/*.dpapi</code>, bound exclusively to your Windows user.",
      "idx.sec.s4.h3": "Ownership Check",
      "idx.sec.s4.p": "Production builds only allow launching Minecraft after verifying the Microsoft account owns Minecraft Java Edition.",

      "idx.sec.c1.h3": "Zero passwords inside the launcher",
      "idx.sec.c1.p": "No embedded WebViews and no custom Microsoft login forms. Authentication happens strictly inside your default browser.",
      "idx.sec.c2.h3": "Zero tokens sent to third parties",
      "idx.sec.c2.p": "OAuth, Xbox Live, XSTS, and Minecraft Services exchanges go straight from your PC to official Microsoft and Mojang endpoints.",
      "idx.sec.c3.h3": "Nebula Account is purely optional",
      "idx.sec.c3.p": "Provides optional profile customization, friends, and chat features. It never replaces Microsoft login and never receives Microsoft tokens.",

      "idx.arch.eyebrow": "Architecture",
      "idx.arch.h2": "Why Rust + Tauri 2 instead of Electron",
      "idx.arch.p": "The previous generation used Electron. Rewriting the core in Rust trimmed installer size, lowered idle memory, and hardened credential storage.",
      "idx.arch.old.h3": "Previous (Electron)",
      "idx.arch.old.li1": "Bundled a full Chromium browser and Node.js runtime.",
      "idx.arch.old.li2": "Higher idle RAM usage while playing Minecraft.",
      "idx.arch.old.li3": "Session tokens historically stored in plaintext JSON.",
      "idx.arch.old.li4": "Downloads and archive extraction inside the JS main process.",
      "idx.arch.new.h3": "Current (Rust + Tauri 2)",
      "idx.arch.new.li1": "Compact NSIS installer (~5–6 MiB) using system WebView2.",
      "idx.arch.new.li2": "Mandatory Windows DPAPI encryption; plaintext secrets omitted.",
      "idx.arch.new.li3": "Concurrent downloads verified by SHA-1 / SHA-256.",
      "idx.arch.new.li4": "Archive extraction guarded against <em>zip-slip</em> and absolute paths.",

      "idx.cta.h2": "Direct, transparent download",
      "idx.cta.p": "Official NSIS installer from GitHub Releases with verifiable SHA-256 checksum and standard Windows uninstaller.",
      "idx.cta.btn1": "Go to Downloads",
      "idx.cta.btn2": "Explore Features",

      /* features.html */
      "feat.hero.eyebrow": "Full Feature Set",
      "feat.hero.h1": "Native tools for every part of Minecraft.",
      "feat.hero.p": "Everything runs isolated per instance with strict validation in Rust to protect your worlds, mods, and credentials.",
      "feat.r1.tag": "Instances",
      "feat.r1.h2": "Isolated instances for 6 loaders",
      "feat.r1.p": "Manage Vanilla, Fabric, Quilt, Forge, NeoForge, and OptiFine without ever modifying your original <code>.minecraft</code> folder.",
      "feat.r1.li1": "Custom icon, banner, and description per profile.",
      "feat.r1.li2": "Mod quarantine (<code>mods/.quarantine/</code>) to restore or delete safely.",
      "feat.r1.li3": "Optional FPS pack (Sodium, Lithium, FerriteCore, EntityCulling) for Fabric.",
      "feat.r1.li4": "Safe ZIP export and modpack share codes.",
      "feat.r2.tag": "Modrinth",
      "feat.r2.h2": "Built-in browser with version picker",
      "feat.r2.p": "Search modpacks, mods, resource packs, and shaders by game version and loader, with download cancellation.",
      "feat.r2.li1": "Integrity hash verification before installation.",
      "feat.r2.li2": "Validated local <code>.mrpack</code> and <code>.zip</code> import.",
      "feat.r2.li3": "No third-party API keys embedded in the binary.",
      "feat.r3.tag": "3D Wardrobe",
      "feat.r3.h2": "3D viewer, outfit composer, and pixel editor",
      "feat.r3.p": "Customize 64×64 or 64×32 skins via PNG drag-and-drop or pixel painting with instant 3D preview.",
      "feat.r3.li1": "Brush, eraser, zone-bounded fill bucket, eyedropper, and zoom.",
      "feat.r3.li2": "Undo/redo (<code>Ctrl+Z</code> / <code>Ctrl+Y</code>) and layer visibility toggles.",
      "feat.r3.li3": "Direct upload to your official Mojang profile with a verified Microsoft account.",
      "feat.r4.tag": "Worlds & Servers",
      "feat.r4.h2": "NBT management, ZIP backups, and SLP ping",
      "feat.r4.p": "Manage <code>level.dat</code>, world backups, <code>options.txt</code>, screenshots, and per-instance <code>servers.dat</code>.",
      "feat.r4.li1": "Atomic <code>servers.dat</code> writes with automatic <code>.bak</code> backup.",
      "feat.r4.li2": "TCP SLP ping for live status, player counts, and server version.",
      "feat.r4.li3": "Multi-instance screenshot gallery and lightbox with zoom/rotate.",
      "feat.r5.tag": "Stats & Crashes",
      "feat.r5.h2": "Live hardware, local history, and safe cleaner",
      "feat.r5.p": "Track CPU, GPU, RAM, per-instance disk usage, and recent sessions stored exclusively on your PC.",
      "feat.r5.li1": "Automatic crash analyzer (OpenGL/GPU, RAM, and mod conflicts).",
      "feat.r5.li2": "Exact preview before deleting temporary files or caches.",
      "feat.r5.li3": "Never deletes <code>saves/</code>, <code>mods/</code>, or <code>config/</code>.",
      "feat.r6.tag": "Java & Settings",
      "feat.r6.h2": "Adoptium Temurin Java and explicit consent",
      "feat.r6.p": "Detects installed Java runtimes, recommends RAM based on system memory, and respects OS defaults.",
      "feat.r6.li1": "On-demand Temurin 8, 17, 21, and 25 downloads with SHA-256 verification.",
      "feat.r6.li2": "High-performance GPU registry toggle is OFF by default (opt-in).",
      "feat.r6.li3": "Optional Mesa3D compatibility with Disable and Uninstall controls.",
      "feat.extra.eyebrow": "Optional Extras",
      "feat.extra.h2": "Social features and desktop polish",
      "feat.e1.h3": "Optional Social (Nebula Account)",
      "feat.e1.p": "Add friends by username, view online presence, and chat in real time over Supabase Realtime. Fully optional.",
      "feat.e2.h3": "System Tray & Single Instance",
      "feat.e2.p": "Prevents duplicate windows, supports <code>--launch-instance</code>, and lets you choose minimize-to-tray or quit.",
      "feat.e3.h3": "JVM Presets & Performance Mode",
      "feat.e3.p": "One-click presets (Aikar's Flags, ZGC, Reset) and a performance mode that switches the animated background to static.",
      "feat.cta.h2": "Ready to install?",
      "feat.cta.p": "Download the official installer from GitHub Releases and verify its SHA-256 checksum.",
      "feat.cta.btn": "Go to Downloads",

      /* download.html */
      "dl.hero.eyebrow": "Verified Download",
      "dl.hero.h1": "Download Nebula Launcher for Windows",
      "dl.hero.p": "Latest release data is loaded directly from GitHub Releases. No third-party downloaders, no bundled software, and verifiable SHA-256 checksums.",
      "dl.status.loading": "Checking GitHub Releases…",
      "dl.status.live": "Public release available",
      "dl.status.fallback": "View releases on GitHub",
      "dl.box.title": "Nebula Launcher (NSIS x64)",
      "dl.box.desc": "Official installer for 64-bit Windows 10 and Windows 11. Please review our <a href=\"terms.html\">Terms & EULA</a> and <a href=\"privacy.html\">Privacy Policy</a>.",
      "dl.meta.ver": "Version",
      "dl.meta.date": "Published",
      "dl.meta.size": "Size",
      "dl.btn.primary_fallback": "View releases on GitHub",
      "dl.btn.checksum": "Download SHA256SUMS.txt",
      "dl.btn.changelog": "View Changelog",
      "dl.t1": "<strong>Direct distribution:</strong> served exclusively from <code>github.com/fonduev/Rust-Nebula-Launcher/releases</code>.",
      "dl.t2": "<strong>No bundled software:</strong> zero ads, extensions, toolbars, or third-party utilities.",
      "dl.t3": "<strong>Registry respect:</strong> the GPU preference toggle is off by default and only written if you enable it in Settings.",
      "dl.t4": "<strong>Clean uninstall:</strong> standard NSIS uninstaller available via <em>Windows Settings → Apps</em>.",
      "dl.c1.h3": "System Requirements",
      "dl.c1.li1": "Windows 10 or Windows 11 (64-bit).",
      "dl.c1.li2": "Microsoft Edge WebView2 (built into Windows 11).",
      "dl.c1.li3": "4 GB RAM minimum (8 GB+ recommended for modpacks).",
      "dl.c1.li4": "Official Microsoft account owning Minecraft.",
      "dl.c2.h3": "Verify Integrity (SHA-256)",
      "dl.c2.p": "Download <code>SHA256SUMS.txt</code> alongside the installer and run in PowerShell:",
      "dl.c3.h3": "Install & Uninstall",
      "dl.c3.li1": "Run the NSIS installer and choose your destination folder.",
      "dl.c3.li2": "Java (Adoptium Temurin) can be downloaded directly inside the launcher.",
      "dl.c3.li3": "To uninstall: Settings → Apps → Nebula Launcher → Uninstall.",
      "dl.note": "<strong>Windows SmartScreen notice:</strong> as an early-stage independent project, the installer does not yet carry a commercial EV code-signing certificate. You can audit the full source code and automated GitHub Actions build at any time.",

      /* faq.html */
      "faq.hero.eyebrow": "Help & Security",
      "faq.hero.h1": "Frequently Asked Questions",
      "faq.hero.p": "Clear answers on Minecraft license requirements, Microsoft OAuth security, file isolation, updates, and support.",
      "faq.q1": "Do I need to own Minecraft?",
      "faq.a1": "Yes, always. Playing Minecraft requires an official Microsoft account that owns Minecraft Java Edition and complies with the <a href=\"https://www.minecraft.net/en-us/eula\" target=\"_blank\" rel=\"noopener\">Minecraft End User License Agreement (EULA)</a>. Production builds require verified ownership to launch the game.",
      "faq.q2": "Is it safe to sign in with Microsoft?",
      "faq.a2": "Yes. Nebula Launcher uses official <strong>OAuth 2.0 + PKCE</strong> in your system browser (never an embedded WebView). It never sees or stores your password, receives the code on a temporary <code>localhost</code> loopback listener, and encrypts tokens locally via Windows DPAPI (<code>vault/*.dpapi</code>). No Microsoft token is ever sent to a third-party server.",
      "faq.q3": "Why is Microsoft sign-in pending approval?",
      "faq.a3": "The OAuth 2.0 + PKCE, Xbox Live, and XSTS flow is implemented and verified. Final Minecraft Services access is pending official app registration approval from Mojang.",
      "faq.q4": "Does it modify my original .minecraft folder?",
      "faq.a4": "No. Every instance, mod, config, world, and screenshot lives in an isolated directory, leaving <code>%APPDATA%/.minecraft</code> completely untouched.",
      "faq.q5": "What is a Nebula Account?",
      "faq.a5": "It is an optional companion profile hosted on Supabase for social features (friends, online presence, chat) and profile customization. It never replaces your official Microsoft account and is never used for Minecraft authentication.",
      "faq.q6": "How does the launcher update?",
      "faq.a6": "The launcher checks the public GitHub Releases API to notify you when a newer release is available. It never runs silent updates or changes system settings without your action.",
      "faq.q7": "How do I uninstall Nebula Launcher?",
      "faq.a7": "Open <strong>Windows Settings → Apps → Installed apps</strong>, locate <strong>Nebula Launcher</strong>, and select <strong>Uninstall</strong>. This runs the standard NSIS uninstaller.",
      "faq.q8": "How do I report a bug or get support?",
      "faq.a8": "Open an issue on <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> with your Windows version, Minecraft/loader version, and the relevant log snippet (never paste emails or tokens).",

      /* terms.html */
      "terms.hero.eyebrow": "Legal Documentation",
      "terms.hero.h1": "Terms of Service & EULA",
      "terms.hero.p": "Last updated: December 29, 2026. Applies to Nebula Launcher and nebuladevstudios.com.",
      "terms.toc.title": "Contents",
      "terms.toc.1": "Trademark Notice",
      "terms.toc.2": "License & EULA",
      "terms.toc.3": "Accounts & Access",
      "terms.toc.4": "Acceptable Use",
      "terms.toc.5": "Warranty & Support",
      "terms.callout": "<strong>NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.</strong> Minecraft is a trademark of Mojang Studios. Purchase the official game at <a href=\"https://www.minecraft.net/\" target=\"_blank\" rel=\"noopener\">minecraft.net</a>.",
      "terms.s1.h2": "1. Official Minecraft License & EULA",
      "terms.s1.p1": "Using Nebula Launcher to play Minecraft requires a valid official license for Minecraft Java Edition and strict compliance with the <a href=\"https://www.minecraft.net/en-us/eula\" target=\"_blank\" rel=\"noopener\">Minecraft End User License Agreement (EULA)</a> and Mojang Usage Guidelines.",
      "terms.s1.p2": "Nebula Launcher does not redistribute proprietary game files; when authorized, it downloads them directly from official Mojang and Microsoft servers.",
      "terms.s2.h2": "2. Microsoft Account & Nebula Account",
      "terms.s2.li1": "<strong>Microsoft Account (required to play in production):</strong> authenticated via browser OAuth 2.0 + PKCE with tokens encrypted locally in Windows DPAPI.",
      "terms.s2.li2": "<strong>Nebula Account (optional):</strong> companion profile hosted on Supabase for profile customization, friends, and real-time chat. It never replaces an official Minecraft license or grants access to official servers.",
      "terms.s3.h2": "3. Acceptable Use",
      "terms.s3.p": "When using the software or optional services, you agree not to:",
      "terms.s3.li1": "Impersonate other players or attempt to bypass authentication or license checks.",
      "terms.s3.li2": "Abuse external APIs queried by the launcher (Microsoft, Mojang, Modrinth, GitHub, Supabase, <code>bytebin.lucko.me</code>, or <code>catbox.moe</code>).",
      "terms.s3.li3": "Distribute malware, illegal content, or abusive material via optional chat or profiles.",
      "terms.s3.p2": "Optional Nebula Accounts violating these rules may be suspended or removed.",
      "terms.s4.h2": "4. Warranty, System Respect & Backups",
      "terms.s4.p1": "The software is provided &ldquo;as is&rdquo;, without express or implied warranties. You are responsible for backing up worlds and configurations before installing mods or changing versions.",
      "terms.s4.p2": "Nebula Launcher never writes GPU preferences to the Windows Registry without explicit opt-in in Settings. For support or legal reports, visit <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a>.",

      /* privacy.html */
      "priv.hero.eyebrow": "Privacy",
      "priv.hero.h1": "Privacy Policy",
      "priv.hero.p": "Last updated: December 29, 2026. Zero telemetry, zero data selling, zero ads, and zero tracking cookies.",
      "priv.toc.title": "Contents",
      "priv.toc.1": "Commitment",
      "priv.toc.2": "Local Data & DPAPI",
      "priv.toc.3": "Nebula Account (Supabase)",
      "priv.toc.4": "External Services",
      "priv.toc.5": "Website Storage",
      "priv.toc.6": "Deletion & Contact",
      "priv.callout": "<strong>Zero telemetry, zero data selling, zero ads.</strong> Nebula Launcher does not collect gameplay analytics, hardware IDs, or browsing behavior.",
      "priv.s1.h2": "1. Microsoft Authentication & Local Storage",
      "priv.s1.p": "Microsoft sign-in runs inside your default browser via OAuth 2.0 + PKCE. The launcher never receives your password and never transmits Microsoft tokens to our own or third-party servers. All launcher data stays on your device:",
      "priv.s1.li1": "<code>vault/*.dpapi</code>: session tokens encrypted strictly with Windows DPAPI (<code>CryptProtectData</code>).",
      "priv.s1.li2": "<code>config.json</code>: local preferences (RAM, JVM flags, language, explicit GPU toggle).",
      "priv.s1.li3": "<code>accounts.json</code> and <code>stats.json</code>: non-sensitive account metadata and local session history.",
      "priv.s2.h2": "2. Optional Nebula Account (Supabase)",
      "priv.s2.p": "Only if you choose to create an optional Nebula Account (companion profile and social features), the following data is stored in Supabase (using only the public <em>publishable key</em>):",
      "priv.s2.li1": "Account email address and chosen profile username.",
      "priv.s2.li2": "Profile skin PNG if you choose to upload one.",
      "priv.s2.li3": "Friendships, direct text messages, and temporary online presence inside the Social tab.",
      "priv.s3.h2": "3. External APIs Queried On Demand",
      "priv.s3.li1": "<strong>Microsoft & Mojang:</strong> official OAuth 2.0 + PKCE sign-in, game downloads, and public skin lookups.",
      "priv.s3.li2": "<strong>Modrinth API:</strong> searching and downloading modpacks, mods, resource packs, and shaders.",
      "priv.s3.li3": "<strong>GitHub Releases / Adoptium:</strong> launcher update checks and on-demand Java Temurin downloads.",
      "priv.s3.li4": "<strong>bytebin.lucko.me & catbox.moe:</strong> only when you explicitly click share modpack or upload screenshot.",
      "priv.s4.h2": "4. Website Storage",
      "priv.s4.p": "<strong>nebuladevstudios.com uses zero tracking cookies, zero analytics, and zero advertising scripts.</strong> The only value stored in your browser is <code>nebula_lang</code> in <code>localStorage</code> to remember your ES/EN language selection.",
      "priv.s5.h2": "5. Data Deletion & Contact",
      "priv.s5.p": "You can remove local files and your DPAPI vault anytime by uninstalling the app or deleting its local folder. To request deletion of an optional Supabase Nebula Account or ask privacy questions, open an issue on <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> (do not post passwords or tokens)."
    }
  };

  var latestReleaseCache = null;

  function detectInitialLang() {
    try {
      var saved = localStorage.getItem(LANG_KEY);
      if (saved === "es" || saved === "en") return saved;
    } catch (_e) {}
    var navLang = (navigator.language || navigator.userLanguage || "es").toLowerCase();
    return navLang.indexOf("en") === 0 ? "en" : "es";
  }

  var currentLang = detectInitialLang();

  function t(key) {
    var dict = I18N[currentLang] || I18N.es;
    return dict[key] !== undefined ? dict[key] : (I18N.es[key] || key);
  }

  function applyTranslations(lang) {
    currentLang = lang === "en" ? "en" : "es";
    document.documentElement.lang = currentLang;

    var titleKey = document.documentElement.getAttribute("data-title-key");
    if (titleKey) document.title = t(titleKey);
    var descKey = document.documentElement.getAttribute("data-desc-key");
    if (descKey) {
      var meta = document.querySelector('meta[name="description"]');
      if (meta) meta.setAttribute("content", t(descKey));
    }

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-html]").forEach(function (el) {
      el.innerHTML = t(el.getAttribute("data-i18n-html"));
    });
    document.querySelectorAll("[data-i18n-alt]").forEach(function (el) {
      el.setAttribute("alt", t(el.getAttribute("data-i18n-alt")));
    });
    document.querySelectorAll("[data-i18n-aria]").forEach(function (el) {
      el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria")));
    });

    document.querySelectorAll("[data-set-lang]").forEach(function (btn) {
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-set-lang") === currentLang));
    });

    if (latestReleaseCache !== null) {
      renderDownloadRelease(latestReleaseCache);
    }
  }

  function initLangSwitch() {
    document.querySelectorAll("[data-set-lang]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var next = btn.getAttribute("data-set-lang");
        try {
          localStorage.setItem(LANG_KEY, next);
        } catch (_e) {}
        applyTranslations(next);
      });
    });
    applyTranslations(currentLang);
  }

  function initMobileNav() {
    var toggle = document.getElementById("menu-toggle");
    var drawer = document.getElementById("mobile-nav");
    if (!toggle || !drawer) return;

    toggle.addEventListener("click", function () {
      var open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!open));
      drawer.classList.toggle("is-open", !open);
    });

    drawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        toggle.setAttribute("aria-expanded", "false");
        drawer.classList.remove("is-open");
      });
    });
  }

  function initShowcaseTabs() {
    var root = document.querySelector("[data-tabs]");
    if (!root) return;
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
    var panels = Array.prototype.slice.call(root.querySelectorAll('[role="tabpanel"]'));

    function activate(tab) {
      var targetId = tab.getAttribute("aria-controls");
      tabs.forEach(function (tabEl) {
        var selected = tabEl === tab;
        tabEl.setAttribute("aria-selected", String(selected));
        tabEl.tabIndex = selected ? 0 : -1;
      });
      panels.forEach(function (panel) {
        panel.hidden = panel.id !== targetId;
      });
    }

    tabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () {
        activate(tab);
      });
      tab.addEventListener("keydown", function (ev) {
        if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
          ev.preventDefault();
          var dir = ev.key === "ArrowRight" ? 1 : -1;
          var next = tabs[(index + dir + tabs.length) % tabs.length];
          activate(next);
          next.focus();
        }
      });
    });
  }

  function initFaq() {
    document.querySelectorAll(".faq-trigger").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var expanded = btn.getAttribute("aria-expanded") === "true";
        var panelId = btn.getAttribute("aria-controls");
        var panel = panelId ? document.getElementById(panelId) : null;
        btn.setAttribute("aria-expanded", String(!expanded));
        if (panel) panel.hidden = expanded;
      });
    });
  }

  function formatMiB(bytes) {
    if (!bytes || typeof bytes !== "number") return "—";
    return (bytes / (1024 * 1024)).toFixed(2) + " MiB";
  }

  function formatDateLocale(iso) {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat(currentLang === "en" ? "en-US" : "es-ES", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(iso));
    } catch (_e) {
      return iso.slice(0, 10);
    }
  }

  function renderDownloadRelease(data) {
    var box = document.getElementById("release-box");
    if (!box) return;
    var elStatus = document.getElementById("dl-status");
    var elVersion = document.getElementById("dl-version");
    var elDate = document.getElementById("dl-date");
    var elSize = document.getElementById("dl-size");
    var elBtn = document.getElementById("dl-primary-btn");
    var elSumBtn = document.getElementById("dl-checksum-btn");
    var elFile = document.getElementById("dl-filename");

    if (!data || !data.tag_name) {
      if (elStatus) {
        elStatus.textContent = t("dl.status.fallback");
        elStatus.className = "pill pill-amber";
      }
      if (elVersion) elVersion.textContent = "—";
      if (elDate) elDate.textContent = "—";
      if (elSize) elSize.textContent = "~5–6 MiB";
      if (elBtn) {
        elBtn.href = GITHUB_RELEASES_URL;
        elBtn.textContent = t("dl.btn.primary_fallback");
      }
      if (elSumBtn) elSumBtn.hidden = true;
      if (elFile) {
        elFile.textContent = currentLang === "en"
          ? "Open GitHub Releases to check available installers."
          : "Abre GitHub Releases para consultar los instaladores disponibles.";
      }
      return;
    }

    var assets = Array.isArray(data.assets) ? data.assets : [];
    var nsis = assets.find(function (a) {
      return typeof a.name === "string" && a.name.toLowerCase().endsWith(".exe");
    });
    var sums = assets.find(function (a) {
      return typeof a.name === "string" && a.name.toUpperCase() === "SHA256SUMS.TXT";
    });

    if (elStatus) {
      elStatus.textContent = t("dl.status.live");
      elStatus.className = "pill pill-emerald";
    }
    if (elVersion) elVersion.textContent = data.tag_name;
    if (elDate) elDate.textContent = formatDateLocale(data.published_at);

    if (nsis) {
      if (elSize) elSize.textContent = formatMiB(nsis.size);
      if (elBtn) {
        elBtn.href = nsis.browser_download_url;
        elBtn.textContent = (currentLang === "en" ? "Download " : "Descargar ") + data.tag_name + " (Windows)";
      }
      if (elFile) {
        elFile.textContent = (currentLang === "en" ? "Official installer: " : "Instalador oficial: ") + nsis.name;
      }
    } else {
      if (elSize) elSize.textContent = "GitHub";
      if (elBtn) {
        elBtn.href = data.html_url || GITHUB_RELEASES_URL;
        elBtn.textContent = (currentLang === "en" ? "Open release " : "Abrir release ") + data.tag_name;
      }
      if (elFile) {
        elFile.textContent = currentLang === "en"
          ? "No Windows installer attached to this release tag yet."
          : "Sin instalador Windows adjunto en esta etiqueta todavía.";
      }
    }

    if (elSumBtn) {
      if (sums && sums.browser_download_url) {
        elSumBtn.href = sums.browser_download_url;
        elSumBtn.textContent = t("dl.btn.checksum");
        elSumBtn.hidden = false;
      } else {
        elSumBtn.hidden = true;
      }
    }
  }

  function initDownloadInfo() {
    if (!document.getElementById("release-box")) return;
    fetch(GITHUB_LATEST_API, {
      headers: { Accept: "application/vnd.github+json" },
    })
      .then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        return resp.json();
      })
      .then(function (data) {
        latestReleaseCache = data;
        renderDownloadRelease(data);
      })
      .catch(function () {
        latestReleaseCache = false;
        renderDownloadRelease(false);
      });
  }

  initLangSwitch();
  initMobileNav();
  initShowcaseTabs();
  initFaq();
  initDownloadInfo();
})();

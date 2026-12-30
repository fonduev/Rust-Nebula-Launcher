/* Nebula Launcher — nebuladevstudios.com
 * Zero external dependencies. Zero ads, zero analytics, zero trackers.
 * Bilingual ES / EN dictionary, showcase tabs, FAQ accordion, mobile menu,
 * subtle IntersectionObserver scroll reveal, and live GitHub Releases lookup.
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
      "footer.bottom_right": "GitHub Releases · Sin telemetría ni anuncios",

      "title.index": "Nebula Launcher — Launcher de Minecraft nativo en Rust",
      "desc.index": "Launcher independiente de Minecraft construido en Rust y Tauri 2: arranque rápido, menor uso de RAM, instancias aisladas y autenticación Microsoft OAuth 2.0 + PKCE con DPAPI.",
      "title.features": "Funciones — Nebula Launcher",
      "desc.features": "Instancias aisladas para 6 loaders, explorador Modrinth, Armario 3D, editor 2D, servidores NBT, analizador de crashes y Java Adoptium Temurin.",
      "title.download": "Descargar — Nebula Launcher para Windows",
      "desc.download": "Descarga directa de Nebula Launcher para Windows 10/11 64-bit desde GitHub Releases con verificación SHA-256.",
      "title.faq": "Preguntas frecuentes — Nebula Launcher",
      "desc.faq": "Respuestas sobre licencia de Minecraft, seguridad OAuth 2.0 + PKCE, aislamiento de .minecraft, actualizaciones y soporte.",
      "title.terms": "Términos de Servicio y EULA — Nebula Launcher",
      "desc.terms": "Términos de Servicio de Nebula Launcher, EULA de Minecraft y aviso de marca de Mojang y Microsoft.",
      "title.privacy": "Política de Privacidad — Nebula Launcher",
      "desc.privacy": "Privacidad en Nebula Launcher: DPAPI local, cuenta Nebula opcional en Supabase, cero telemetría, cero anuncios y cero rastreadores.",

      /* index.html */
      "idx.hero.pill": "Microsoft OAuth en revisión de Mojang",
      "idx.hero.h1": "Un launcher independiente para Minecraft, escrito en Rust.",
      "idx.hero.lead": "Arranque rápido, menor consumo de memoria y cada instancia aislada fuera de tu carpeta .minecraft. Sin anuncios, sin telemetría y con código abierto.",
      "idx.hero.cta_dl": "Descargar para Windows",
      "idx.hero.cta_gh": "Ver en GitHub",
      "idx.hero.meta": "v0.1.1 · Windows 10/11 x64 · Open Source · SHA-256",
      "idx.hero.img_alt": "Vista principal de Nebula Launcher con panorama de la instancia activa, visor 3D y accesos rápidos.",
      "idx.hero.note": "<strong>Nota de licencia:</strong> para jugar Minecraft se requiere una cuenta oficial de Microsoft con licencia adquirida. El login OAuth 2.0 + PKCE ya está implementado y espera la aprobación de Mojang.",

      "idx.sc.label": "Interfaz real",
      "idx.sc.h2": "Diseñado para quitar fricción antes de jugar.",
      "idx.sc.p": "Capturas reales del binario compilado para Windows, sin maquetas.",
      "idx.sc.t1": "Inicio",
      "idx.sc.t2": "Instancias",
      "idx.sc.t3": "Armario 3D",
      "idx.sc.t4": "Diagnóstico",

      "idx.sc.p1.tag": "Inicio",
      "idx.sc.p1.h3": "Panoramas reales por versión y lanzamiento limpio.",
      "idx.sc.p1.p": "El fondo refleja automáticamente el panorama de la versión seleccionada o el banner de tu modpack.",
      "idx.sc.p1.li1": "RAM recomendada según la memoria física del equipo.",
      "idx.sc.p1.li2": "Accesos directos a Mundos, Capturas y options.txt.",
      "idx.sc.p1.li3": "Visor de skin 3D en vivo con animaciones.",

      "idx.sc.p2.tag": "Instancias",
      "idx.sc.p2.h3": "Seis loaders separados de tu .minecraft.",
      "idx.sc.p2.p": "Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine en carpetas independientes con mods, mundos y Java propios.",
      "idx.sc.p2.li1": "Búsqueda e instalación directa desde Modrinth.",
      "idx.sc.p2.li2": "Cuarentena de mods y exportación ZIP segura.",
      "idx.sc.p2.li3": "Selector de versión antes de instalar cada modpack.",

      "idx.sc.p3.tag": "Armario 3D",
      "idx.sc.p3.h3": "Compositor de capas y editor píxel a píxel.",
      "idx.sc.p3.p": "Carga skins 64×64 o 64×32, pinta por zona con zoom y previsualiza los cambios al instante en 3D.",
      "idx.sc.p3.li1": "Pincel, borrador, relleno delimitado y cuentagotas.",
      "idx.sc.p3.li2": "Deshacer/rehacer y visibilidad por capa corporal.",
      "idx.sc.p3.li3": "Subida al perfil de Mojang con cuenta Microsoft verificada.",

      "idx.sc.p4.tag": "Diagnóstico",
      "idx.sc.p4.h3": "Hardware en vivo y limpieza segura.",
      "idx.sc.p4.p": "Consulta CPU, GPU, RAM e historial de 7 días sin enviar datos fuera de tu equipo.",
      "idx.sc.p4.li1": "Lectura nativa mediante sysinfo.",
      "idx.sc.p4.li2": "Vista previa exacta antes de borrar temporales.",
      "idx.sc.p4.li3": "Nunca toca saves/, mods/ ni config/.",

      /* Bento */
      "idx.b.label": "Ingeniería",
      "idx.b.h2": "Pensado como software de escritorio serio.",
      "idx.b.p": "Un núcleo nativo en Rust + Tauri 2 para velocidad, aislamiento y verificación real en cada paso.",

      "idx.b1.h3": "Motor nativo Rust + Tauri 2",
      "idx.b1.p": "Sin Chromium ni Node.js empaquetado. Usa el WebView2 de Windows para reducir peso y consumo en reposo.",
      "idx.b1.lbl1": "Launcher Electron típico",
      "idx.b1.val1": "~95–140 MiB",
      "idx.b1.lbl2": "Nebula Launcher v0.1.1 (NSIS)",
      "idx.b1.val2": "5.57 MiB",

      "idx.b2.h3": "Aislamiento total de .minecraft",
      "idx.b2.p": "Seis loaders coexistiendo sin sobrescribir configuraciones ni mezclar librerías.",
      "idx.b2.t1": "intacta",
      "idx.b2.t2": "aislada",
      "idx.b2.t3": "aislada",
      "idx.b2.t4": "aislada",

      "idx.b3.h3": "Java Adoptium Temurin automático",
      "idx.b3.p": "Detecta tus instalaciones y descarga Temurin oficial validado por SHA-256 solo cuando falta una versión.",
      "idx.b3.ok": "SHA-256 OK",

      "idx.b4.h3": "Analizador de crashes integrado",
      "idx.b4.p": "Inspecciona el log, hs_err_pid* y mods duplicados al cerrarse con error, sin alterar archivos por su cuenta.",
      "idx.b4.head_l": "Crash report scanner",
      "idx.b4.head_r": "solo diagnóstico",
      "idx.b4.c1_t": "OpenGL / GPU",
      "idx.b4.c1_d": "Detecta fallos de driver o acceso nativo gráfico.",
      "idx.b4.c2_t": "Memoria RAM",
      "idx.b4.c2_d": "Identifica OutOfMemoryError y heap insuficiente.",
      "idx.b4.c3_t": "Mods",
      "idx.b4.c3_d": "Localiza mixins en conflicto o JARs duplicados.",

      /* OAuth flow */
      "idx.oa.label": "Autenticación Microsoft",
      "idx.oa.h2": "OAuth 2.0 + PKCE en tu navegador. Tokens cifrados en local.",
      "idx.oa.p": "Nebula Launcher nunca ve tu contraseña de Microsoft ni envía tokens de sesión a servidores propios o de terceros.",
      "idx.oa.s1.h3": "Iniciar sesión",
      "idx.oa.s1.p": "El usuario inicia el flujo oficial desde el launcher con reto PKCE S256 y parámetro <code>state</code>.",
      "idx.oa.s2.h3": "Navegador del sistema",
      "idx.oa.s2.p": "Se abre <code>login.microsoftonline.com</code> en tu navegador habitual; nunca en una WebView embebida.",
      "idx.oa.s3.h3": "Callback en localhost",
      "idx.oa.s3.p": "Un servidor loopback temporal (IPv4/IPv6) recibe el código y valida <code>state</code> antes de cerrarse.",
      "idx.oa.s4.h3": "Windows DPAPI local",
      "idx.oa.s4.p": "Los tokens se cifran con <code>CryptProtectData</code> en <code>vault/*.dpapi</code> dentro de tu equipo.",
      "idx.oa.f1.t": "Cero contraseñas",
      "idx.oa.f1.d": "El launcher jamás solicita ni guarda tu contraseña de Microsoft.",
      "idx.oa.f2.t": "Cero terceros",
      "idx.oa.f2.d": "Los tokens solo viajan directo entre tu PC y Microsoft/Mojang.",
      "idx.oa.f3.t": "Nebula Account opcional",
      "idx.oa.f3.d": "Solo perfil, amigos y chat en la nube; no sustituye tu licencia.",

      "idx.cta.h2": "Listo para probar v0.1.1 en Windows.",
      "idx.cta.p": "Descarga oficial desde GitHub Releases con suma SHA-256 y desinstalador estándar NSIS.",
      "idx.cta.btn1": "Descargar para Windows",
      "idx.cta.btn2": "Ver funciones",

      /* features.html */
      "feat.hero.label": "Funciones",
      "feat.hero.h1": "Todo lo esencial en un solo binario nativo.",
      "feat.hero.p": "Cada módulo opera de forma aislada sobre tus instancias locales con validación estricta en Rust.",
      "feat.r1.tag": "Instancias",
      "feat.r1.h2": "Seis loaders aislados de .minecraft",
      "feat.r1.p": "Gestiona Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine en carpetas independientes con mods y ajustes propios.",
      "feat.r1.li1": "Icono, banner y descripción personalizables por perfil.",
      "feat.r1.li2": "Cuarentena de mods en <code>mods/.quarantine/</code> para restaurar sin borrar.",
      "feat.r1.li3": "Pack FPS opcional para Fabric y exportación ZIP segura.",
      "feat.r2.tag": "Modrinth",
      "feat.r2.h2": "Explorador integrado con selector de versión",
      "feat.r2.p": "Busca modpacks, mods, texturas y shaders filtrando por versión y loader, con cancelación en vivo.",
      "feat.r2.li1": "Validación de hashes antes de instalar cada archivo.",
      "feat.r2.li2": "Importación local <code>.mrpack</code> y <code>.zip</code> protegida contra zip-slip.",
      "feat.r2.li3": "Sin claves API incrustadas en el binario.",
      "feat.r3.tag": "Armario 3D",
      "feat.r3.h2": "Visor 3D, capas y editor píxel a píxel",
      "feat.r3.p": "Arrastra una skin PNG (64×64 o 64×32) o edita cada parte del cuerpo con previsualización 3D inmediata.",
      "feat.r3.li1": "Pincel, borrador, bote de relleno por zona, cuentagotas y zoom.",
      "feat.r3.li2": "Historial deshacer/rehacer y visibilidad por capa.",
      "feat.r3.li3": "Subida directa a Mojang con cuenta Microsoft verificada.",
      "feat.r4.tag": "Mundos y servidores",
      "feat.r4.h2": "Gestión NBT, backups ZIP y ping SLP",
      "feat.r4.p": "Administra <code>level.dat</code>, copias de seguridad, <code>options.txt</code>, capturas y <code>servers.dat</code>.",
      "feat.r4.li1": "Escritura atómica de <code>servers.dat</code> con copia <code>.bak</code>.",
      "feat.r4.li2": "Ping SLP por TCP para estado, jugadores y versión real.",
      "feat.r4.li3": "Galería multi-instancia con lightbox, zoom y rotación.",
      "feat.r5.tag": "Estadísticas",
      "feat.r5.h2": "Hardware en vivo y limpiador protegido",
      "feat.r5.p": "CPU, GPU, RAM, espacio en disco e historial de sesiones almacenados exclusivamente en local.",
      "feat.r5.li1": "Analizador automático de crashes (OpenGL, RAM, mods).",
      "feat.r5.li2": "Vista previa exacta antes de borrar temporales o cachés.",
      "feat.r5.li3": "Nunca toca <code>saves/</code>, <code>mods/</code> ni <code>config/</code>.",
      "feat.r6.tag": "Ajustes y Java",
      "feat.r6.h2": "Adoptium Temurin y consentimiento explícito",
      "feat.r6.p": "Elige qué Java usa cada instancia y controla qué opciones del sistema se activan.",
      "feat.r6.li1": "Descarga bajo demanda de Temurin 8/17/21/25 con SHA-256.",
      "feat.r6.li2": "Preferencia GPU en el Registro apagada por defecto (opt-in).",
      "feat.r6.li3": "Compatibilidad Mesa3D opcional con Desactivar y Desinstalar.",
      "feat.extra.label": "Complementos",
      "feat.extra.h2": "Detalles pensados para el día a día.",
      "feat.e1.h3": "Social opcional (Nebula Account)",
      "feat.e1.p": "Amigos, presencia en línea y chat en tiempo real sobre Supabase Realtime. Completamente opcional.",
      "feat.e2.h3": "Bandeja e instancia única",
      "feat.e2.p": "Enfoca la ventana abierta, soporta <code>--launch-instance</code> y pregunta si minimizar o salir.",
      "feat.cta.h2": "Descarga el binario oficial.",
      "feat.cta.p": "Compilado automáticamente en GitHub Actions con SHA-256 verificable.",
      "feat.cta.btn": "Ir a descargas",

      /* download.html */
      "dl.hero.label": "Descargas",
      "dl.hero.h1": "Descargar para Windows",
      "dl.hero.p": "Datos consultados en vivo desde GitHub Releases. Distribución directa sin instaladores de terceros.",
      "dl.status.loading": "Consultando GitHub Releases…",
      "dl.status.live": "Release pública disponible",
      "dl.status.fallback": "Ver releases en GitHub",
      "dl.box.title": "Nebula Launcher (NSIS x64)",
      "dl.box.desc": "Windows 10 y Windows 11 de 64 bits. Al instalar aceptas nuestros <a href=\"terms.html\">Términos y EULA</a> y la <a href=\"privacy.html\">Política de Privacidad</a>.",
      "dl.meta.ver": "Versión",
      "dl.meta.date": "Publicación",
      "dl.meta.size": "Tamaño",
      "dl.btn.primary_fallback": "Ver releases en GitHub",
      "dl.btn.bootstrap": "Descargar NebulaSetup.exe",
      "dl.btn.classic_nsis": "Instalador clásico NSIS (.exe)",
      "dl.btn.checksum": "SHA256SUMS.txt",
      "dl.btn.changelog": "Changelog",
      "dl.t1.t": "Distribución directa",
      "dl.t1.d": "Solo desde GitHub Releases (fonduev/Rust-Nebula-Launcher).",
      "dl.t2.t": "Sin software adicional",
      "dl.t2.d": "Cero anuncios, barras, extensiones ni utilidades de terceros.",
      "dl.t3.t": "Registro intacto por defecto",
      "dl.t3.d": "El ajuste de GPU es opt-in explícito desde Ajustes.",
      "dl.t4.t": "Desinstalación estándar",
      "dl.t4.d": "Disponible en Configuración de Windows → Aplicaciones.",
      "dl.c1.h3": "Requisitos del sistema",
      "dl.c1.li1": "Windows 10 o Windows 11 (64 bits).",
      "dl.c1.li2": "Microsoft Edge WebView2 (incluido en Windows 11).",
      "dl.c1.li3": "4 GB de RAM mínimo (8 GB+ recomendados con mods).",
      "dl.c1.li4": "Cuenta oficial de Microsoft con Minecraft adquirido.",
      "dl.c2.h3": "Verificar integridad (SHA-256)",
      "dl.c2.p": "Descarga <code>SHA256SUMS.txt</code> junto con el instalador y ejecuta en PowerShell:",
      "dl.note": "<strong>Windows SmartScreen y firma de código:</strong> al ser un proyecto independiente en fase inicial, el instalador puede mostrar un aviso mientras completamos la firma gratuita proporcionada por <a href=\"https://signpath.io/\" target=\"_blank\" rel=\"noopener\">SignPath.io</a> con certificado de <a href=\"https://signpath.org/\" target=\"_blank\" rel=\"noopener\">SignPath Foundation</a> (<em>&ldquo;Free code signing provided by SignPath.io, certificate by SignPath Foundation — application in progress&rdquo;</em>). Consulta nuestra <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher#code-signing-policy\" target=\"_blank\" rel=\"noopener\">Code Signing Policy</a> o audita el código y la compilación de GitHub Actions antes de ejecutarlo.",

      /* faq.html */
      "faq.hero.label": "Soporte",
      "faq.hero.h1": "Preguntas frecuentes",
      "faq.hero.p": "Respuestas directas sobre licencias, seguridad OAuth, aislamiento y mantenimiento.",
      "faq.q1": "¿Necesito tener Minecraft comprado?",
      "faq.a1": "Sí, siempre. Jugar a Minecraft requiere una cuenta oficial de Microsoft con Minecraft Java Edition adquirido y cumplir el <a href=\"https://www.minecraft.net/es-es/eula\" target=\"_blank\" rel=\"noopener\">EULA de Minecraft</a>. Las compilaciones oficiales exigen licencia verificada.",
      "faq.q2": "¿Es seguro iniciar sesión con Microsoft?",
      "faq.a2": "Sí. Usa OAuth 2.0 + PKCE en tu navegador del sistema (sin WebViews embebidas), no maneja ni almacena contraseñas, recibe el código en un servidor temporal de <code>localhost</code> y cifra los tokens localmente con Windows DPAPI (<code>vault/*.dpapi</code>). Ningún token de Microsoft se envía a terceros.",
      "faq.q3": "¿Por qué el login de Microsoft aparece pendiente de aprobación?",
      "faq.a3": "El flujo OAuth 2.0 + PKCE, Xbox Live y XSTS ya está implementado y probado. El paso final en Minecraft Services está pendiente de aprobación oficial del registro de aplicación por parte de Mojang.",
      "faq.q4": "¿Toca mi carpeta .minecraft?",
      "faq.a4": "No. Todas las instancias, mods, mundos y capturas viven en una carpeta aislada independiente; tu <code>%APPDATA%/.minecraft</code> original permanece intacta.",
      "faq.q5": "¿Qué es Nebula Account?",
      "faq.a5": "Un perfil complementario opcional en Supabase para personalización, amigos y chat en tiempo real. No sustituye tu cuenta Microsoft ni se usa para autenticar Minecraft.",
      "faq.q6": "¿Cómo se actualiza?",
      "faq.a6": "Consulta la API pública de GitHub Releases para avisarte de versiones nuevas. Nunca instala cambios silenciosos sin tu confirmación.",
      "faq.q7": "¿Cómo lo desinstalo o reporto un error?",
      "faq.a7": "Desinstala desde <strong>Configuración de Windows → Aplicaciones → Nebula Launcher</strong>. Para reportar errores abre un ticket en <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> sin incluir correos ni tokens.",

      /* terms.html */
      "terms.hero.label": "Legal",
      "terms.hero.h1": "Términos de Servicio y EULA",
      "terms.hero.p": "Última actualización: 29 de diciembre de 2026.",
      "terms.toc.title": "Índice",
      "terms.toc.1": "Aviso oficial",
      "terms.toc.2": "Licencia y EULA",
      "terms.toc.3": "Cuentas",
      "terms.toc.4": "Uso aceptable",
      "terms.toc.5": "Garantías y soporte",
      "terms.callout": "<strong>No es un producto oficial de Minecraft. No está aprobado ni asociado con Mojang ni Microsoft.</strong> Compra el juego oficialmente en <a href=\"https://www.minecraft.net/\" target=\"_blank\" rel=\"noopener\">minecraft.net</a>.",
      "terms.s1.h2": "1. Licencia oficial y EULA",
      "terms.s1.p1": "Ejecutar Minecraft mediante Nebula Launcher requiere una licencia oficial de Minecraft Java Edition y el cumplimiento del <a href=\"https://www.minecraft.net/es-es/eula\" target=\"_blank\" rel=\"noopener\">Acuerdo de Licencia de Usuario Final (EULA)</a> de Mojang Studios.",
      "terms.s1.p2": "Nebula Launcher no redistribuye archivos propietarios del juego: cuando cuentas con licencia verificada, los descarga directo desde los servidores oficiales de Mojang y Microsoft.",
      "terms.s2.h2": "2. Cuenta Microsoft y Nebula Account",
      "terms.s2.li1": "<strong>Cuenta Microsoft (requerida para jugar):</strong> autenticada vía OAuth 2.0 + PKCE en tu navegador con tokens cifrados localmente mediante Windows DPAPI.",
      "terms.s2.li2": "<strong>Nebula Account (opcional):</strong> perfil complementario en Supabase para amigos, chat y personalización. No sustituye una licencia oficial de Minecraft.",
      "terms.s3.h2": "3. Uso aceptable",
      "terms.s3.p": "Al usar el software te comprometes a no:",
      "terms.s3.li1": "Suplantar identidades ni intentar eludir controles de autenticación o licencia.",
      "terms.s3.li2": "Abusar de las APIs externas (Microsoft, Mojang, Modrinth, GitHub, Supabase, <code>bytebin.lucko.me</code> o <code>catbox.moe</code>).",
      "terms.s3.li3": "Distribuir malware o contenido abusivo en perfiles o chat opcional.",
      "terms.s3.p2": "Las cuentas Nebula opcionales que infrinjan estas reglas podrán suspenderse o eliminarse.",
      "terms.s4.h2": "4. Garantías y soporte",
      "terms.s4.p1": "El software se entrega &ldquo;tal cual&rdquo;, sin garantías explícitas ni implícitas. Eres responsable de respaldar tus mundos antes de instalar mods o cambiar versiones.",
      "terms.s4.p2": "No modificamos el Registro de Windows sin opt-in explícito en Ajustes. Soporte y reportes en <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a>.",

      /* privacy.html */
      "priv.hero.label": "Privacidad",
      "priv.hero.h1": "Política de Privacidad",
      "priv.hero.p": "Última actualización: 29 de diciembre de 2026.",
      "priv.toc.title": "Índice",
      "priv.toc.1": "Compromiso",
      "priv.toc.2": "Datos locales y DPAPI",
      "priv.toc.3": "Nebula Account",
      "priv.toc.4": "APIs externas",
      "priv.toc.5": "Sitio web",
      "priv.toc.6": "Contacto",
      "priv.callout": "<strong>Cero telemetría, cero anuncios, cero venta de datos.</strong> Nebula Launcher no recopila estadísticas de uso ni rastrea tu navegación.",
      "priv.s1.h2": "1. Autenticación Microsoft y datos locales",
      "priv.s1.p": "El login de Microsoft ocurre en tu navegador mediante OAuth 2.0 + PKCE. El launcher nunca ve tu contraseña ni envía tokens de Microsoft a terceros. Todo permanece en tu equipo:",
      "priv.s1.li1": "<code>vault/*.dpapi</code>: tokens cifrados con Windows DPAPI (<code>CryptProtectData</code>).",
      "priv.s1.li2": "<code>config.json</code>: ajustes locales (RAM, flags JVM, idioma y opción explícita de GPU).",
      "priv.s1.li3": "<code>accounts.json</code> y <code>stats.json</code>: metadatos no sensibles e historial local.",
      "priv.s2.h2": "2. Nebula Account opcional (Supabase)",
      "priv.s2.p": "Solo si creas una Nebula Account opcional (perfil y funciones sociales), se guarda en Supabase (usando únicamente la <em>publishable key</em>):",
      "priv.s2.li1": "Correo electrónico y nombre de perfil.",
      "priv.s2.li2": "Imagen de skin si decides subir una.",
      "priv.s2.li3": "Amistades, mensajes directos y presencia temporal en Social.",
      "priv.s3.h2": "3. APIs externas bajo demanda",
      "priv.s3.li1": "<strong>Microsoft y Mojang:</strong> autenticación OAuth 2.0 + PKCE, descarga del juego y skins públicas.",
      "priv.s3.li2": "<strong>Modrinth:</strong> búsqueda y descarga de modpacks, mods, texturas y shaders.",
      "priv.s3.li3": "<strong>GitHub Releases / Adoptium:</strong> avisos de versión y descarga opcional de Java Temurin.",
      "priv.s3.li4": "<strong>bytebin.lucko.me y catbox.moe:</strong> solo si decides compartir un modpack o subir una captura.",
      "priv.s4.h2": "4. Almacenamiento en este sitio web",
      "priv.s4.p": "Este sitio no utiliza cookies de rastreo, analítica ni scripts publicitarios. Solo guarda <code>nebula_lang</code> en <code>localStorage</code> para recordar ES o EN.",
      "priv.s5.h2": "5. Eliminación de datos y contacto",
      "priv.s5.p": "Puedes eliminar los archivos locales en cualquier momento o desinstalar la app. Para eliminar una cuenta Nebula opcional en Supabase, abre un issue en <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> (sin publicar contraseñas ni tokens)."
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
      "footer.bottom_right": "GitHub Releases · Zero telemetry, zero ads",

      "title.index": "Nebula Launcher — Native Rust Minecraft Launcher",
      "desc.index": "Independent Minecraft launcher built in Rust and Tauri 2: fast startup, low RAM footprint, isolated instances, and Microsoft OAuth 2.0 + PKCE with DPAPI.",
      "title.features": "Features — Nebula Launcher",
      "desc.features": "Isolated instances for 6 loaders, Modrinth browser, 3D Wardrobe, 2D editor, NBT servers, crash analyzer, and Adoptium Temurin Java.",
      "title.download": "Download — Nebula Launcher for Windows",
      "desc.download": "Direct download for Nebula Launcher on 64-bit Windows 10/11 from GitHub Releases with SHA-256 verification.",
      "title.faq": "FAQ — Nebula Launcher",
      "desc.faq": "Answers about Minecraft license requirements, OAuth 2.0 + PKCE security, .minecraft isolation, updates, and support.",
      "title.terms": "Terms of Service & EULA — Nebula Launcher",
      "desc.terms": "Nebula Launcher Terms of Service, Minecraft EULA reference, and Mojang/Microsoft trademark notice.",
      "title.privacy": "Privacy Policy — Nebula Launcher",
      "desc.privacy": "Privacy at Nebula Launcher: local DPAPI, optional Supabase Nebula Account, zero telemetry, zero ads, and zero trackers.",

      /* index.html */
      "idx.hero.pill": "Microsoft OAuth pending Mojang review",
      "idx.hero.h1": "An independent Minecraft launcher, written in Rust.",
      "idx.hero.lead": "Fast startup, lower memory usage, and every instance isolated outside your .minecraft folder. No ads, no telemetry, and open source.",
      "idx.hero.cta_dl": "Download for Windows",
      "idx.hero.cta_gh": "View on GitHub",
      "idx.hero.meta": "v0.1.1 · Windows 10/11 x64 · Open Source · SHA-256",
      "idx.hero.img_alt": "Nebula Launcher main view showing the active version panorama, 3D skin viewer, and quick actions.",
      "idx.hero.note": "<strong>License notice:</strong> playing Minecraft requires an official Microsoft account that owns Minecraft. OAuth 2.0 + PKCE is implemented and awaiting Mojang app review approval.",

      "idx.sc.label": "Real interface",
      "idx.sc.h2": "Built to remove friction before you play.",
      "idx.sc.p": "Actual captures from the compiled Windows binary, never mockups.",
      "idx.sc.t1": "Home",
      "idx.sc.t2": "Instances",
      "idx.sc.t3": "3D Wardrobe",
      "idx.sc.t4": "Diagnostics",

      "idx.sc.p1.tag": "Home",
      "idx.sc.p1.h3": "Per-version panoramas and clean launch.",
      "idx.sc.p1.p": "The backdrop automatically matches the selected version's panorama or your modpack banner.",
      "idx.sc.p1.li1": "Recommended RAM based on system memory.",
      "idx.sc.p1.li2": "Direct shortcuts to Worlds, Screenshots, and options.txt.",
      "idx.sc.p1.li3": "Live 3D skin viewer with animation controls.",

      "idx.sc.p2.tag": "Instances",
      "idx.sc.p2.h3": "Six loaders kept apart from .minecraft.",
      "idx.sc.p2.p": "Vanilla, Fabric, Quilt, Forge, NeoForge, and OptiFine in separate folders with dedicated mods, worlds, and Java.",
      "idx.sc.p2.li1": "Built-in Modrinth search and one-click install.",
      "idx.sc.p2.li2": "Mod quarantine and safe ZIP export.",
      "idx.sc.p2.li3": "Version picker before installing any modpack.",

      "idx.sc.p3.tag": "3D Wardrobe",
      "idx.sc.p3.h3": "Layered outfits and pixel-level editing.",
      "idx.sc.p3.p": "Drop in 64×64 or 64×32 skins, paint per body region with zoom, and preview instantly in 3D.",
      "idx.sc.p3.li1": "Brush, eraser, zone-bounded fill, and eyedropper.",
      "idx.sc.p3.li2": "Undo/redo history and per-layer visibility toggles.",
      "idx.sc.p3.li3": "Upload to your Mojang profile with a verified Microsoft account.",

      "idx.sc.p4.tag": "Diagnostics",
      "idx.sc.p4.h3": "Live hardware and safe cache cleanup.",
      "idx.sc.p4.p": "View CPU, GPU, RAM, and 7-day history without sending data off your PC.",
      "idx.sc.p4.li1": "Native hardware metrics via sysinfo.",
      "idx.sc.p4.li2": "Exact preview before deleting temporary caches.",
      "idx.sc.p4.li3": "Never touches saves/, mods/, or config/.",

      /* Bento */
      "idx.b.label": "Engineering",
      "idx.b.h2": "Built like serious desktop software.",
      "idx.b.p": "A native Rust + Tauri 2 core for speed, isolation, and verified downloads at every step.",

      "idx.b1.h3": "Native Rust + Tauri 2 engine",
      "idx.b1.p": "No bundled Chromium or Node.js. Uses Windows WebView2 to keep binary size and idle RAM low.",
      "idx.b1.lbl1": "Typical Electron launcher",
      "idx.b1.val1": "~95–140 MiB",
      "idx.b1.lbl2": "Nebula Launcher v0.1.1 (NSIS)",
      "idx.b1.val2": "5.57 MiB",

      "idx.b2.h3": "Total .minecraft isolation",
      "idx.b2.p": "Six loaders side by side without overwriting settings or mixing libraries.",
      "idx.b2.t1": "untouched",
      "idx.b2.t2": "isolated",
      "idx.b2.t3": "isolated",
      "idx.b2.t4": "isolated",

      "idx.b3.h3": "Automatic Adoptium Temurin Java",
      "idx.b3.p": "Detects installed runtimes and fetches official Temurin verified by SHA-256 only when missing.",
      "idx.b3.ok": "SHA-256 OK",

      "idx.b4.h3": "Built-in crash analyzer",
      "idx.b4.p": "Reads logs, hs_err_pid*, and duplicate mods after abnormal exits without auto-modifying your files.",
      "idx.b4.head_l": "Crash report scanner",
      "idx.b4.head_r": "read-only diagnosis",
      "idx.b4.c1_t": "OpenGL / GPU",
      "idx.b4.c1_d": "Flags driver crashes and native graphics faults.",
      "idx.b4.c2_t": "System RAM",
      "idx.b4.c2_d": "Detects OutOfMemoryError and low heap limits.",
      "idx.b4.c3_t": "Mods",
      "idx.b4.c3_d": "Spots mixin conflicts and duplicate JAR files.",

      /* OAuth flow */
      "idx.oa.label": "Microsoft Authentication",
      "idx.oa.h2": "OAuth 2.0 + PKCE in your browser. Encrypted locally.",
      "idx.oa.p": "Nebula Launcher never sees your Microsoft password and never sends session tokens to third-party servers.",
      "idx.oa.s1.h3": "Start sign-in",
      "idx.oa.s1.p": "The user starts the official flow inside the launcher with a PKCE S256 challenge and <code>state</code>.",
      "idx.oa.s2.h3": "System browser",
      "idx.oa.s2.p": "Opens <code>login.microsoftonline.com</code> in your default browser; never inside an embedded WebView.",
      "idx.oa.s3.h3": "Localhost callback",
      "idx.oa.s3.p": "A temporary dual-stack loopback server receives the code and validates <code>state</code> before closing.",
      "idx.oa.s4.h3": "Local Windows DPAPI",
      "idx.oa.s4.p": "Tokens are encrypted with <code>CryptProtectData</code> into <code>vault/*.dpapi</code> on your PC.",
      "idx.oa.f1.t": "Zero passwords",
      "idx.oa.f1.d": "The launcher never prompts for or stores your Microsoft password.",
      "idx.oa.f2.t": "Zero third parties",
      "idx.oa.f2.d": "Tokens travel strictly between your PC and Microsoft/Mojang.",
      "idx.oa.f3.t": "Optional Nebula Account",
      "idx.oa.f3.d": "Companion cloud profile for friends and chat; never replaces your license.",

      "idx.cta.h2": "Ready to try v0.1.1 on Windows.",
      "idx.cta.p": "Direct official download from GitHub Releases with SHA-256 checksum and standard NSIS uninstaller.",
      "idx.cta.btn1": "Download for Windows",
      "idx.cta.btn2": "See features",

      /* features.html */
      "feat.hero.label": "Features",
      "feat.hero.h1": "Everything essential in one native binary.",
      "feat.hero.p": "Every module runs isolated over your local instances with strict validation in Rust.",
      "feat.r1.tag": "Instances",
      "feat.r1.h2": "Six loaders isolated from .minecraft",
      "feat.r1.p": "Manage Vanilla, Fabric, Quilt, Forge, NeoForge, and OptiFine in separate directories with dedicated mods and settings.",
      "feat.r1.li1": "Custom icon, banner, and description per profile.",
      "feat.r1.li2": "Mod quarantine under <code>mods/.quarantine/</code> to restore without deleting.",
      "feat.r1.li3": "Optional Fabric FPS pack and safe ZIP export.",
      "feat.r2.tag": "Modrinth",
      "feat.r2.h2": "Built-in browser with version picker",
      "feat.r2.p": "Search modpacks, mods, resource packs, and shaders by game version and loader with live cancellation.",
      "feat.r2.li1": "Hash verification before installing every file.",
      "feat.r2.li2": "Local <code>.mrpack</code> and <code>.zip</code> import guarded against zip-slip.",
      "feat.r2.li3": "No third-party API keys embedded in the binary.",
      "feat.r3.tag": "3D Wardrobe",
      "feat.r3.h2": "3D viewer, outfits, and pixel editor",
      "feat.r3.p": "Drop a PNG skin (64×64 or 64×32) or paint each body region with instant 3D preview.",
      "feat.r3.li1": "Brush, eraser, zone-bounded fill, eyedropper, and zoom.",
      "feat.r3.li2": "Undo/redo history and per-layer visibility toggles.",
      "feat.r3.li3": "Direct upload to Mojang with a verified Microsoft account.",
      "feat.r4.tag": "Worlds & Servers",
      "feat.r4.h2": "NBT management, ZIP backups, and SLP ping",
      "feat.r4.p": "Manage <code>level.dat</code>, backups, <code>options.txt</code>, screenshots, and <code>servers.dat</code>.",
      "feat.r4.li1": "Atomic <code>servers.dat</code> writes with <code>.bak</code> backup.",
      "feat.r4.li2": "TCP SLP ping for live status, players, and version.",
      "feat.r4.li3": "Multi-instance gallery with lightbox, zoom, and rotate.",
      "feat.r5.tag": "Stats",
      "feat.r5.h2": "Live hardware and protected cleaner",
      "feat.r5.p": "CPU, GPU, RAM, disk usage, and session history stored exclusively on your device.",
      "feat.r5.li1": "Automatic crash analyzer (OpenGL, RAM, mods).",
      "feat.r5.li2": "Exact preview before deleting temporary caches.",
      "feat.r5.li3": "Never touches <code>saves/</code>, <code>mods/</code>, or <code>config/</code>.",
      "feat.r6.tag": "Settings & Java",
      "feat.r6.h2": "Adoptium Temurin and explicit consent",
      "feat.r6.p": "Choose which Java each instance uses and control every optional system preference.",
      "feat.r6.li1": "On-demand Temurin 8/17/21/25 downloads verified by SHA-256.",
      "feat.r6.li2": "GPU registry preference disabled by default (opt-in).",
      "feat.r6.li3": "Optional Mesa3D compatibility with Disable and Uninstall.",
      "feat.extra.label": "Extras",
      "feat.extra.h2": "Thoughtful desktop details.",
      "feat.e1.h3": "Optional Social (Nebula Account)",
      "feat.e1.p": "Friends, online presence, and real-time chat over Supabase Realtime. Strictly optional.",
      "feat.e2.h3": "Tray & single instance",
      "feat.e2.p": "Focuses the existing window, supports <code>--launch-instance</code>, and asks minimize or quit.",
      "feat.cta.h2": "Download the official binary.",
      "feat.cta.p": "Built automatically on GitHub Actions with verifiable SHA-256 checksum.",
      "feat.cta.btn": "Go to Downloads",

      /* download.html */
      "dl.hero.label": "Downloads",
      "dl.hero.h1": "Download for Windows",
      "dl.hero.p": "Release metadata loaded live from GitHub Releases. Direct distribution without third-party installers.",
      "dl.status.loading": "Checking GitHub Releases…",
      "dl.status.live": "Public release available",
      "dl.status.fallback": "View releases on GitHub",
      "dl.box.title": "Nebula Launcher (NSIS x64)",
      "dl.box.desc": "64-bit Windows 10 and Windows 11. Installing means agreeing to our <a href=\"terms.html\">Terms & EULA</a> and <a href=\"privacy.html\">Privacy Policy</a>.",
      "dl.meta.ver": "Version",
      "dl.meta.date": "Published",
      "dl.meta.size": "Size",
      "dl.btn.primary_fallback": "View releases on GitHub",
      "dl.btn.bootstrap": "Download NebulaSetup.exe",
      "dl.btn.classic_nsis": "Classic offline NSIS installer (.exe)",
      "dl.btn.checksum": "SHA256SUMS.txt",
      "dl.btn.changelog": "Changelog",
      "dl.t1.t": "Direct distribution",
      "dl.t1.d": "Only from GitHub Releases (fonduev/Rust-Nebula-Launcher).",
      "dl.t2.t": "Zero bundled software",
      "dl.t2.d": "No ads, toolbars, extensions, or third-party utilities.",
      "dl.t3.t": "Registry untouched by default",
      "dl.t3.d": "GPU preference is explicit opt-in from Settings.",
      "dl.t4.t": "Standard uninstall",
      "dl.t4.d": "Available in Windows Settings → Apps.",
      "dl.c1.h3": "System requirements",
      "dl.c1.li1": "Windows 10 or Windows 11 (64-bit).",
      "dl.c1.li2": "Microsoft Edge WebView2 (included on Windows 11).",
      "dl.c1.li3": "4 GB RAM minimum (8 GB+ recommended with mods).",
      "dl.c1.li4": "Official Microsoft account owning Minecraft.",
      "dl.c2.h3": "Verify integrity (SHA-256)",
      "dl.c2.p": "Download <code>SHA256SUMS.txt</code> alongside the installer and run in PowerShell:",
      "dl.note": "<strong>Windows SmartScreen &amp; code signing:</strong> as an early independent project, the installer may show a SmartScreen warning until signing is active. Free code signing provided by <a href=\"https://signpath.io/\" target=\"_blank\" rel=\"noopener\">SignPath.io</a>, certificate by <a href=\"https://signpath.org/\" target=\"_blank\" rel=\"noopener\">SignPath Foundation</a> — application in progress. Read our <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher#code-signing-policy\" target=\"_blank\" rel=\"noopener\">Code Signing Policy</a> or audit the source code and GitHub Actions build before running it.",

      /* faq.html */
      "faq.hero.label": "Support",
      "faq.hero.h1": "Frequently asked questions",
      "faq.hero.p": "Straight answers about licensing, OAuth security, isolation, and maintenance.",
      "faq.q1": "Do I need to own Minecraft?",
      "faq.a1": "Yes, always. Playing Minecraft requires an official Microsoft account that owns Minecraft Java Edition and complies with the <a href=\"https://www.minecraft.net/en-us/eula\" target=\"_blank\" rel=\"noopener\">Minecraft EULA</a>. Production builds enforce verified ownership.",
      "faq.q2": "Is it safe to sign in with Microsoft?",
      "faq.a2": "Yes. It uses OAuth 2.0 + PKCE in your system browser (no embedded WebViews), never sees or stores passwords, receives the authorization code on a temporary <code>localhost</code> listener, and encrypts tokens locally via Windows DPAPI (<code>vault/*.dpapi</code>). Zero Microsoft tokens leave your PC for third-party servers.",
      "faq.q3": "Why is Microsoft sign-in pending approval?",
      "faq.a3": "The OAuth 2.0 + PKCE, Xbox Live, and XSTS flow is implemented and verified. Final access to Minecraft Services awaits official app registration approval from Mojang.",
      "faq.q4": "Does it touch my .minecraft folder?",
      "faq.a4": "No. Every instance, mod, world, and screenshot lives in an isolated directory; your original <code>%APPDATA%/.minecraft</code> remains untouched.",
      "faq.q5": "What is a Nebula Account?",
      "faq.a5": "An optional companion profile on Supabase for profile customization, friends, and real-time chat. It never replaces Microsoft sign-in or authenticates Minecraft.",
      "faq.q6": "How does it update?",
      "faq.a6": "It checks the public GitHub Releases API to notify you when a newer release exists. It never installs silent updates without your confirmation.",
      "faq.q7": "How do I uninstall or report a bug?",
      "faq.a7": "Uninstall via <strong>Windows Settings → Apps → Nebula Launcher</strong>. To report bugs, open an issue on <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> without sharing emails or tokens.",

      /* terms.html */
      "terms.hero.label": "Legal",
      "terms.hero.h1": "Terms of Service & EULA",
      "terms.hero.p": "Last updated: December 29, 2026.",
      "terms.toc.title": "Contents",
      "terms.toc.1": "Official notice",
      "terms.toc.2": "License & EULA",
      "terms.toc.3": "Accounts",
      "terms.toc.4": "Acceptable use",
      "terms.toc.5": "Warranty & support",
      "terms.callout": "<strong>NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.</strong> Purchase the official game at <a href=\"https://www.minecraft.net/\" target=\"_blank\" rel=\"noopener\">minecraft.net</a>.",
      "terms.s1.h2": "1. Official License & EULA",
      "terms.s1.p1": "Playing Minecraft through Nebula Launcher requires an official Minecraft Java Edition license and compliance with the <a href=\"https://www.minecraft.net/en-us/eula\" target=\"_blank\" rel=\"noopener\">Minecraft End User License Agreement (EULA)</a>.",
      "terms.s1.p2": "Nebula Launcher does not redistribute proprietary game files; when verified, it downloads them straight from official Mojang and Microsoft servers.",
      "terms.s2.h2": "2. Microsoft Account & Nebula Account",
      "terms.s2.li1": "<strong>Microsoft Account (required to play):</strong> authenticated via browser OAuth 2.0 + PKCE with tokens encrypted locally in Windows DPAPI.",
      "terms.s2.li2": "<strong>Nebula Account (optional):</strong> companion Supabase profile for friends, chat, and customization. Never replaces an official Minecraft license.",
      "terms.s3.h2": "3. Acceptable Use",
      "terms.s3.p": "By using the software, you agree not to:",
      "terms.s3.li1": "Impersonate others or attempt to bypass authentication or license checks.",
      "terms.s3.li2": "Abuse external APIs (Microsoft, Mojang, Modrinth, GitHub, Supabase, <code>bytebin.lucko.me</code>, or <code>catbox.moe</code>).",
      "terms.s3.li3": "Distribute malware or abusive content via optional profiles or chat.",
      "terms.s3.p2": "Optional Nebula Accounts violating these rules may be suspended or removed.",
      "terms.s4.h2": "4. Warranty & Support",
      "terms.s4.p1": "The software is provided &ldquo;as is&rdquo;, without express or implied warranties. You are responsible for backing up worlds before installing mods or changing versions.",
      "terms.s4.p2": "We never modify the Windows Registry without explicit opt-in in Settings. Support and reports live at <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a>.",

      /* privacy.html */
      "priv.hero.label": "Privacy",
      "priv.hero.h1": "Privacy Policy",
      "priv.hero.p": "Last updated: December 29, 2026.",
      "priv.toc.title": "Contents",
      "priv.toc.1": "Commitment",
      "priv.toc.2": "Local data & DPAPI",
      "priv.toc.3": "Nebula Account",
      "priv.toc.4": "External APIs",
      "priv.toc.5": "Website",
      "priv.toc.6": "Contact",
      "priv.callout": "<strong>Zero telemetry, zero ads, zero data selling.</strong> Nebula Launcher does not collect usage analytics or track your browsing.",
      "priv.s1.h2": "1. Microsoft Auth & Local Data",
      "priv.s1.p": "Microsoft login runs in your browser via OAuth 2.0 + PKCE. The launcher never sees your password or sends Microsoft tokens to third parties. Everything stays on your PC:",
      "priv.s1.li1": "<code>vault/*.dpapi</code>: tokens encrypted with Windows DPAPI (<code>CryptProtectData</code>).",
      "priv.s1.li2": "<code>config.json</code>: local settings (RAM, JVM flags, language, explicit GPU toggle).",
      "priv.s1.li3": "<code>accounts.json</code> and <code>stats.json</code>: non-sensitive metadata and local history.",
      "priv.s2.h2": "2. Optional Nebula Account (Supabase)",
      "priv.s2.p": "Only if you create an optional Nebula Account (profile and social features), Supabase stores (using only the public <em>publishable key</em>):",
      "priv.s2.li1": "Email address and profile name.",
      "priv.s2.li2": "Skin image if you choose to upload one.",
      "priv.s2.li3": "Friendships, direct messages, and temporary Social presence.",
      "priv.s3.h2": "3. External APIs On Demand",
      "priv.s3.li1": "<strong>Microsoft & Mojang:</strong> OAuth 2.0 + PKCE authentication, game downloads, and public skins.",
      "priv.s3.li2": "<strong>Modrinth:</strong> searching and downloading modpacks, mods, resource packs, and shaders.",
      "priv.s3.li3": "<strong>GitHub Releases / Adoptium:</strong> release notifications and optional Java Temurin downloads.",
      "priv.s3.li4": "<strong>bytebin.lucko.me & catbox.moe:</strong> only when you click share modpack or upload screenshot.",
      "priv.s4.h2": "4. Website Storage",
      "priv.s4.p": "This website uses no tracking cookies, no analytics, and no advertising scripts. It only saves <code>nebula_lang</code> in <code>localStorage</code> to remember ES or EN.",
      "priv.s5.h2": "5. Data Deletion & Contact",
      "priv.s5.p": "You can remove local files anytime or uninstall the app. To request deletion of an optional Supabase Nebula Account, open an issue on <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> (never post passwords or tokens)."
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

  function initReveal() {
    var els = document.querySelectorAll("[data-reveal]");
    if (!els.length) return;
    if (
      !("IntersectionObserver" in window) ||
      (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    ) {
      els.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }
    var obs = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.05, rootMargin: "0px 0px 80px 0px" }
    );
    els.forEach(function (el) { obs.observe(el); });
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
    var elClassicWrap = document.getElementById("dl-classic-wrap");
    var elClassicLink = document.getElementById("dl-classic-link");

    if (!data || !data.tag_name) {
      if (elStatus) {
        elStatus.textContent = t("dl.status.fallback");
        elStatus.className = "pill pill-warn";
      }
      if (elVersion) elVersion.textContent = "—";
      if (elDate) elDate.textContent = "—";
      if (elSize) elSize.textContent = "—";
      if (elBtn) {
        elBtn.href = GITHUB_RELEASES_URL;
        elBtn.textContent = t("dl.btn.primary_fallback");
      }
      if (elSumBtn) elSumBtn.hidden = true;
      if (elClassicWrap) elClassicWrap.hidden = true;
      if (elFile) {
        elFile.textContent = currentLang === "en"
          ? "Open GitHub Releases to check available installers."
          : "Abre GitHub Releases para consultar los instaladores disponibles.";
      }
      return;
    }

    var assets = Array.isArray(data.assets) ? data.assets : [];
    var bootstrap = assets.find(function (a) {
      return typeof a.name === "string" && a.name.toLowerCase() === "nebulasetup.exe";
    });
    var nsis = assets.find(function (a) {
      return typeof a.name === "string" && a.name.toLowerCase().endsWith("-setup.exe");
    }) || assets.find(function (a) {
      return typeof a.name === "string" && a.name.toLowerCase().endsWith(".exe") && a.name.toLowerCase() !== "nebulasetup.exe";
    });
    var sums = assets.find(function (a) {
      return typeof a.name === "string" && a.name.toUpperCase() === "SHA256SUMS.TXT";
    });

    if (elStatus) {
      elStatus.textContent = t("dl.status.live");
      elStatus.className = "pill pill-ok";
    }
    if (elVersion) elVersion.textContent = data.tag_name;
    if (elDate) elDate.textContent = formatDateLocale(data.published_at);

    if (bootstrap && bootstrap.browser_download_url) {
      if (elSize) elSize.textContent = formatMiB(bootstrap.size);
      if (elBtn) {
        elBtn.href = bootstrap.browser_download_url;
        elBtn.textContent = t("dl.btn.bootstrap");
      }
      if (elFile) {
        elFile.textContent = bootstrap.name + (nsis ? " · " + nsis.name : "");
      }
      if (elClassicWrap && elClassicLink && nsis && nsis.browser_download_url) {
        elClassicLink.href = nsis.browser_download_url;
        elClassicLink.textContent = t("dl.btn.classic_nsis") + " (" + formatMiB(nsis.size) + ")";
        elClassicWrap.hidden = false;
      } else if (elClassicWrap) {
        elClassicWrap.hidden = true;
      }
    } else if (nsis) {
      if (elSize) elSize.textContent = formatMiB(nsis.size);
      if (elBtn) {
        elBtn.href = nsis.browser_download_url;
        elBtn.textContent = (currentLang === "en" ? "Download " : "Descargar ") + data.tag_name + " (Windows)";
      }
      if (elFile) {
        elFile.textContent = nsis.name;
      }
      if (elClassicWrap) elClassicWrap.hidden = true;
    } else {
      if (elSize) elSize.textContent = "GitHub";
      if (elBtn) {
        elBtn.href = data.html_url || GITHUB_RELEASES_URL;
        elBtn.textContent = (currentLang === "en" ? "Open release " : "Abrir release ") + data.tag_name;
      }
      if (elFile) {
        elFile.textContent = currentLang === "en"
          ? "No Windows installer attached yet."
          : "Sin instalador Windows adjunto todavía.";
      }
      if (elClassicWrap) elClassicWrap.hidden = true;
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
  initReveal();
  initDownloadInfo();
})();

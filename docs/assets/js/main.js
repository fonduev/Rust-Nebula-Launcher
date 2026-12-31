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
      "guide.p4": "Comprueba primero la versión de Java de la instancia. Si el fallo apareció al instalar un mod, muévelo a cuarentena y prueba de nuevo. Cambia una sola cosa por intento. Para pedir ayuda, indica las versiones del juego, de Java y del cargador. Omite correos, rutas personales y tokens.",
      "guide.h5": "04 · Si el juego se cierra",
      "guide.p3": "Cierra el juego y selecciona la instancia correcta en Inicio. En Mundos, respalda el mundo y guarda otra copia del ZIP fuera de la carpeta de la instancia. Abre el ZIP y comprueba que contiene level.dat y los datos del mundo. Para probar una versión nueva, utiliza una copia en otra instancia.",
      "guide.h4": "03 · Haz una copia antes de actualizar",
      "guide.p2": "En Explorar, abre Mods. Comprueba la instancia de destino, la versión del juego y el cargador antes de elegir un archivo. Un mod para Forge no siempre funciona en Fabric aunque coincida el número de Minecraft. Si el autor exige una biblioteca adicional, revisa también su versión.",
      "guide.h3": "02 · Comprueba el destino antes de instalar",
      "guide.p1": "Pregunta qué versión de Minecraft y qué cargador de mods usa el servidor. En Instancias, pulsa Nueva instancia, elige esa combinación y ponle un nombre reconocible, por ejemplo «Amigos · Fabric 1.21.1». Si juegas sin mods en tu mundo personal, crea otra instancia con Vanilla.",
      "guide.h2": "01 · Empieza por la versión del servidor",
      "guide.lead": "Cómo separar una partida de supervivencia de la que usas con amigos y probar cambios sin arriesgar el mundo original.",
      "guide.h1": "Dos partidas, dos configuraciones",
      "desc.guide": "Crea instancias separadas, elige mods compatibles y protege tus mundos antes de actualizar en Nebula Launcher.",
      "title.guide": "Cómo organizar instancias y respaldar mundos · Nebula Launcher",
      "guide.more": "Aprende a organizar tus instancias →",
      "guide.link": "Guía de instancias",
      "dl.c2.p.linux": "En la carpeta de descargas, ejecuta este comando. Compara el resultado con la línea de tu archivo en <code>SHA256SUMS.txt</code>. Si difiere, descártalo.",
      "dl.c1.li2.linux": "Secret Service desbloqueado para sesiones y WebKitGTK 4.1 (Debian). AppImage puede requerir FUSE 2.",
      "dl.c1.li1.linux": "Linux x86_64 con escritorio X11 o Wayland.",
      "dl.t4.d.linux": "Ejecuta NebulaSetup-linux-x86_64 --uninstall, borra el AppImage o quita el .deb con tu gestor.",
      "dl.t4.t.linux": "Desinstalación",
      "dl.t3.d.linux": "Para guardar sesiones se necesita Secret Service.",
      "dl.t3.t.linux": "Sesión privada",
      "dl.chmod": "Después de verificar el archivo, dale permiso de ejecución y ábrelo.",
      "dl.btn.deb": "Paquete Debian (.deb)",
      "dl.btn.image": "Descargar AppImage",
      "dl.btn.linux_setup": "Descargar asistente (Linux)",
      "dl.btn.direct": "Descargas directas",
      "dl.box.desc.linux": "Al instalar aceptas los <a href=\"terms.html\">Términos y EULA</a> y la <a href=\"privacy.html\">Política de privacidad</a>.",
      "dl.box.title.linux": "Nebula Launcher para Linux x86_64",
      "dl.fallback.note": "Consulta en GitHub qué instaladores están disponibles.",
      "dl.platforms": "Sistema operativo",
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
      "footer.bottom_left": "© 2026 Nebula Studios · Mantenimiento a cargo de fonduev",
      "footer.bottom_right": "GitHub Releases · Sin telemetría ni anuncios",

      "title.index": "Nebula Launcher · Instancias y mods para Minecraft Java",
      "desc.index": "Organiza versiones, mods, mundos y capturas de Minecraft Java Edition con Nebula Launcher, un proyecto independiente de código abierto.",
      "title.features": "Funciones — Nebula Launcher",
      "desc.features": "Instancias aisladas para 6 loaders, explorador Modrinth, Armario 3D, editor 2D, servidores NBT, analizador de crashes y Java Adoptium Temurin.",
      "title.download": "Descargar Nebula Launcher",
      "desc.download": "Consulta los instaladores disponibles en GitHub Releases y comprueba su integridad antes de instalar Nebula Launcher.",
      "title.faq": "Preguntas frecuentes — Nebula Launcher",
      "desc.faq": "Respuestas sobre licencia de Minecraft, seguridad OAuth 2.0 + PKCE, aislamiento de .minecraft, actualizaciones y soporte.",
      "title.terms": "Términos de Servicio y EULA — Nebula Launcher",
      "desc.terms": "Términos de Servicio de Nebula Launcher, EULA de Minecraft y aviso de marca de Mojang y Microsoft.",
      "title.privacy": "Política de Privacidad — Nebula Launcher",
      "desc.privacy": "Cómo maneja Nebula tus sesiones, perfiles, archivos de juego y preferencias del sitio web.",

      /* index.html */
      "guide.live.title": "05 · Qué puedes cambiar mientras juegas",
      "guide.live.p": "En la beta del taller de escritorio, abre Instancias → Taller → Nebula Client con el juego cerrado. Instala el cliente y una versión compatible de Fabric API. La beta apunta a Minecraft Java 1.21.11 y 26.x con Fabric.",
      "guide.live.steps": "Inicia esa instancia desde Nebula y vuelve al taller. Espera a que aparezca «En vivo» y cambia un indicador. La fila confirma si está activo en la partida. Los mods externos necesitan integrar este control. En la pestaña Mods, los cambios de archivos quedan pendientes hasta que cierres el juego.",
      "gallery.open": "Ampliar captura",
      "gallery.close": "Cerrar",
      "gallery.prev": "Anterior",
      "gallery.next": "Siguiente",
      "gallery.views": "Vistas del launcher",
      "gallery.home": "Inicio · Nebula Launcher (Windows y Linux)",
      "shot.workshop": "Taller con la lista de mods instalados y el catálogo de Modrinth",
      "shot.client": "Panel de Nebula Client con los interruptores y la vista previa del HUD",
      "shot.instances": "Instancias de Minecraft y sus versiones",
      "shot.discover": "Explorador de contenido de Modrinth",
      "shot.wardrobe": "Armario con vista de la skin en 3D",
      "shot.servers": "Servidores de la instancia",
      "shot.stats": "Estadísticas del launcher",
      "shot.settings": "Preferencias del launcher",

      "idx.hero.pill": "Launcher independiente de código abierto",
      "idx.hero.h1": "Cada mundo con sus mods.",
      "idx.hero.lead": "Organiza tus partidas de Minecraft Java en instancias separadas. Cambia de versión, instala mods y conserva los ajustes de cada mundo.",
      "idx.hero.cta_dl": "Ver descargas",
      "idx.hero.cta_gh": "Ver el taller",
      "idx.hero.meta": "Sin anuncios · Sin telemetría",
      "idx.hero.img_alt": "Vista principal de Nebula Launcher con panorama de la instancia activa, visor 3D y accesos rápidos.",
      "idx.hero.note": "<strong>Inicio de sesión oficial con Microsoft activo.</strong> Para jugar se requiere una cuenta Microsoft con licencia verificada de Minecraft Java Edition.",

      "idx.sc.label": "Dentro de Nebula",
      "idx.sc.h2": "Prepara tu próxima partida",
      "idx.sc.p": "Explora la interfaz actual para Windows y Linux. Pulsa cualquier captura para ampliarla.",
      "idx.sc.t1": "Taller de mods",
      "idx.sc.t2": "Instancias",
      "idx.sc.t3": "Armario 3D",
      "idx.sc.t4": "Nebula Client",

      "idx.sc.p1.tag": "Taller de modpacks",
      "idx.sc.p1.h3": "Prueba un mod sin perder los demás",
      "idx.sc.p1.p": "Busca en Modrinth y compara los resultados con lo que ya tienes instalado en la instancia.",
      "idx.sc.p1.li1": "Filtra por versión/loader y resuelve dependencias.",
      "idx.sc.p1.li2": "Desactiva archivos sin borrarlos.",
      "idx.sc.p1.li3": "Actualizaciones con respaldo y rollback antes de abrir el juego.",

      "idx.sc.p2.tag": "Instancias",
      "idx.sc.p2.h3": "Cambia de versión sin mezclar partidas",
      "idx.sc.p2.p": "Vanilla, Fabric, Quilt, Forge, NeoForge y OptiFine en carpetas independientes con mods, mundos y Java propios.",
      "idx.sc.p2.li1": "Importa desde .minecraft, Modrinth, Prism o CurseForge.",
      "idx.sc.p2.li2": "Cuarentena de mods y exportación .mrpack, ZIP o Server Pack.",
      "idx.sc.p2.li3": "Selector de versión antes de instalar cada modpack.",

      "idx.sc.p3.tag": "Armario 3D",
      "idx.sc.p3.h3": "Edita tu skin y revisa cada capa",
      "idx.sc.p3.p": "Carga skins 64×64 o 64×32, pinta por zona con zoom y previsualiza los cambios al instante en 3D.",
      "idx.sc.p3.li1": "Pincel, borrador, relleno delimitado y cuentagotas.",
      "idx.sc.p3.li2": "Deshacer/rehacer y visibilidad por capa corporal.",
      "idx.sc.p3.li3": "Subida al perfil de Mojang con cuenta Microsoft verificada.",

      "idx.sc.p4.tag": "En desarrollo · Fabric",
      "idx.sc.p4.h3": "Interruptores en plena partida",
      "idx.sc.p4.p": "Nebula Client está diseñado para cambiar módulos compatibles desde el taller y confirmar su estado en el juego.",
      "idx.sc.p4.li1": "FPS, coordenadas y reloj local.",
      "idx.sc.p4.li2": "El HUD requiere Fabric API.",
      "idx.sc.p4.li3": "Los JAR convencionales requieren reiniciar.",

      /* Bento */
      "idx.b.label": "Ingeniería",
      "idx.b.h2": "Qué instala Nebula en tu equipo",
      "idx.b.p": "El launcher, las instancias y las versiones de Java se gestionan por separado.",

      "idx.b1.h3": "Asistentes NebulaSetup (Windows y Linux)",
      "idx.b1.p": "Nebula se desarrolla en Rust y Tauri 2 con instaladores verificados por SHA-256 y firma Ed25519. El tamaño del instalador no incluye el juego, Java ni tus mods.",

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
      "idx.oa.s4.h3": "Sesiones protegidas",
      "idx.oa.s4.p": "Windows usa DPAPI. En Linux, Nebula solo guarda sesiones con Secret Service desbloqueado.",
      "idx.oa.f1.t": "Cero contraseñas",
      "idx.oa.f1.d": "El launcher jamás solicita ni guarda tu contraseña de Microsoft.",
      "idx.oa.f2.t": "Cero terceros",
      "idx.oa.f2.d": "Los tokens solo viajan directo entre tu PC y Microsoft/Mojang.",
      "idx.oa.f3.t": "Nebula Account opcional",
      "idx.oa.f3.d": "Solo perfil, amigos y chat en la nube. La licencia se comprueba con Microsoft.",

      "idx.cta.h2": "Elige cómo instalar Nebula.",
      "idx.cta.p": "Comprueba el tamaño, la fecha y la suma SHA-256 de cada versión publicada.",
      "idx.cta.btn1": "Ver descargas",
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
      "feat.r1.li3": "Pack FPS opcional para Fabric y exportación (.mrpack, ZIP, CurseForge, Prism y Server Pack).",
      "feat.r2.tag": "Modrinth",
      "feat.r2.h2": "Explorador integrado con selector de versión",
      "feat.r2.p": "Busca modpacks, mods, texturas y shaders filtrando por versión y loader, con cancelación en vivo.",
      "feat.r2.li1": "Resolución automática de dependencias y validación SHA-512/SHA-1.",
      "feat.r2.li2": "Importación desde .minecraft, Modrinth, Prism, CurseForge, <code>.mrpack</code> y <code>.zip</code>.",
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
      "feat.r5.li2": "Exportar diagnóstico (<code>.zip</code> sanitizado sin correos ni tokens) y vista previa de limpieza.",
      "feat.r5.li3": "Nunca toca <code>saves/</code>, <code>mods/</code> ni <code>config/</code>.",
      "feat.r6.tag": "Ajustes y Java",
      "feat.r6.h2": "Adoptium Temurin y consentimiento explícito",
      "feat.r6.p": "Elige qué Java usa cada instancia y controla qué opciones del sistema se activan.",
      "feat.r6.li1": "Descarga bajo demanda de Temurin 8/17/21/25 con SHA-256.",
      "feat.r6.li2": "Preferencia GPU en el Registro apagada por defecto (opt-in).",
      "feat.r6.li3": "Compatibilidad Mesa3D opcional con Desactivar y Desinstalar.",
      "feat.extra.label": "Complementos",
      "feat.extra.h2": "Detalles pensados para el día a día.",
      "feat.e1.h3": "Social y vinculación opcional",
      "feat.e1.p": "Amigos, visibilidad de actividad configurable, chat en tiempo real sobre Supabase y vinculación pública opcional (UUID/nombre sin tokens Microsoft).",
      "feat.e2.h3": "Onboarding, Ctrl+K y bandeja",
      "feat.e2.p": "Asistente inicial en 3 pasos, paleta rápida <code>Ctrl+K</code>, soporte <code>--launch-instance</code> y bandeja del sistema.",
      "feat.cta.h2": "Descarga el binario oficial.",
      "feat.cta.p": "Compilado automáticamente en GitHub Actions con SHA-256 verificable.",
      "feat.cta.btn": "Ir a descargas",

      /* download.html */
      "dl.hero.label": "Descargas",
      "dl.hero.h1": "Descargar Nebula Launcher",
      "dl.hero.p": "Elige un paquete de la última versión publicada en GitHub. Comprueba la suma SHA-256 antes de abrirlo.",
      "dl.status.loading": "Consultando GitHub Releases…",
      "dl.status.live": "Versión publicada",
      "dl.status.fallback": "No pudimos consultar la última versión",
      "dl.box.title": "Nebula Launcher (Windows x64)",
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
      "dl.c2.p": "Abre PowerShell en la carpeta de descargas y ejecuta el comando. Compara el resultado con la línea del archivo en <code>SHA256SUMS.txt</code>. Si difiere, descártalo.",
      "dl.note": "<strong>Windows SmartScreen:</strong> Nebula Launcher es software open-source y el instalador aún no cuenta con un certificado comercial de firma de código, por lo que Windows SmartScreen puede mostrar un aviso preventivo (<em>&ldquo;Más información → Ejecutar de todas formas&rdquo;</em>). Antes de ejecutarlo, puedes comprobar su integridad descargando <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/releases/latest/download/SHA256SUMS.txt\" target=\"_blank\" rel=\"noopener\">SHA256SUMS.txt</a>, ejecutando <code>Get-FileHash NebulaSetup.exe -Algorithm SHA256</code> y revisando el <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher\" target=\"_blank\" rel=\"noopener\">código fuente en GitHub</a>.",
      "dl.linux_note": "<strong>Linux (NebulaSetup, AppImage y .deb):</strong> usa <code>NebulaSetup-linux-x86_64</code> para instalar en tu usuario sin <code>sudo</code> con verificación automática de SHA-256 y firma Ed25519 (<code>--uninstall</code> para desinstalar), o usa <code>.AppImage</code> / <code>.deb</code> (<code>sudo apt install ./Nebula.Launcher_*.deb</code> si falta FUSE 2).",

      /* faq.html */
      "faq.hero.label": "Soporte",
      "faq.hero.h1": "Preguntas frecuentes",
      "faq.hero.p": "Respuestas directas sobre licencias, seguridad OAuth, aislamiento y mantenimiento.",
      "faq.q1": "¿Necesito tener Minecraft comprado?",
      "faq.a1": "Sí, siempre. Jugar a Minecraft requiere una cuenta oficial de Microsoft con Minecraft Java Edition adquirido y cumplir el <a href=\"https://www.minecraft.net/es-es/eula\" target=\"_blank\" rel=\"noopener\">EULA de Minecraft</a>. Las compilaciones oficiales exigen licencia verificada.",
      "faq.q2": "¿Es seguro iniciar sesión con Microsoft?",
      "faq.a2": "El inicio de sesión usa OAuth 2.0 con PKCE en tu navegador. Nebula no pide tu contraseña de Microsoft. Windows protege las sesiones con DPAPI. En Linux, Nebula solo guarda sesiones con Secret Service desbloqueado.",
      "faq.q3": "¿Cómo funciona el inicio de sesión con Microsoft?",
      "faq.a3": "El inicio de sesión oficial con Microsoft está activo y verifica tu licencia de Minecraft Java Edition en tu navegador. Crear una cuenta Nebula es opcional y no desbloquea el juego.",
      "faq.q4": "¿Toca mi carpeta .minecraft?",
      "faq.a4": "No. Todas las instancias, mods, mundos y capturas viven en una carpeta aislada independiente; tu <code>%APPDATA%/.minecraft</code> original permanece intacta.",
      "faq.q5": "¿Qué es Nebula Account?",
      "faq.a5": "Un perfil complementario opcional en Supabase para personalización, amigos, chat en tiempo real y vinculación pública opcional de identidad (UUID/nombre, sin subir tokens Microsoft). No sustituye tu cuenta Microsoft.",
      "faq.q6": "¿Cómo se actualiza?",
      "faq.a6": "Windows y AppImage (también instalado vía NebulaSetup) permiten verificar e instalar actualizaciones firmadas desde Ajustes. Con paquete Debian (.deb), instala la nueva versión con tu gestor de paquetes.",
      "faq.q7": "¿Cómo lo desinstalo o reporto un error?",
      "faq.a7": "En Windows, abre Configuración → Aplicaciones y desinstala Nebula Launcher. En Linux, ejecuta <code>NebulaSetup-linux-x86_64 --uninstall</code>, borra el AppImage o quita el paquete .deb. Respalda tus mundos antes de borrar datos y reporta fallos en <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\">GitHub Issues</a>.",
      "faq.q8": "¿Cómo funciona el modo sin conexión?",
      "faq.a8": "Tras verificar tu sesión y preparar la instancia una vez con red, activa Modo sin conexión desde Inicio o Ajustes para lanzar partidas locales y en red LAN conservando tu jugador y datos.",

      /* terms.html */
      "terms.hero.label": "Legal",
      "terms.hero.h1": "Términos de Servicio y EULA",
      "terms.hero.p": "Última actualización: 31 de diciembre de 2026.",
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
      "terms.s2.li1": "<strong>Cuenta Microsoft (necesaria para jugar).</strong> El inicio de sesión usa OAuth 2.0 y PKCE en el navegador. Windows protege la sesión con DPAPI. En Linux, Nebula solo guarda sesiones con Secret Service desbloqueado.",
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
      "priv.hero.p": "Última actualización: 31 de diciembre de 2026.",
      "priv.toc.title": "Índice",
      "priv.toc.1": "Compromiso",
      "priv.toc.2": "Datos locales y sesiones",
      "priv.toc.3": "Nebula Account",
      "priv.toc.4": "APIs externas",
      "priv.toc.5": "Sitio web",
      "priv.toc.6": "Contacto",
      "priv.callout": "<strong>Cero telemetría, cero anuncios, cero venta de datos.</strong> Nebula Launcher no recopila estadísticas de uso ni rastrea tu navegación.",
      "priv.s1.h2": "1. Autenticación Microsoft y datos locales",
      "priv.s1.p": "El login de Microsoft ocurre en tu navegador mediante OAuth 2.0 + PKCE. El launcher nunca ve tu contraseña ni envía tokens de Microsoft a terceros. Todo permanece en tu equipo:",
      "priv.s1.li1": "Windows cifra los tokens de Microsoft y Nebula con DPAPI en <code>vault/*.dpapi</code>. En Linux, Nebula solo utiliza el llavero del escritorio (Secret Service). Si está bloqueado o no está disponible, la sesión no se guarda. Al quitar una cuenta desde Ajustes se elimina su sesión guardada.",
      "priv.s1.li2": "<code>config.json</code>: ajustes locales (RAM, flags JVM, idioma y opción explícita de GPU).",
      "priv.s1.li3": "<code>accounts.json</code>, <code>stats.json</code> y diagnósticos bajo demanda (<code>.zip</code> sanitizado que redacta rutas de usuario, correos y tokens).",
      "priv.s2.h2": "2. Nebula Account opcional (Supabase)",
      "priv.s2.p": "Solo si creas una Nebula Account opcional (perfil y funciones sociales), se guarda en Supabase (usando únicamente la <em>publishable key</em>):",
      "priv.s2.li1": "Correo electrónico, nombre de perfil y metadatos públicos opcionales (UUID y nombre vinculado, jamás tokens Microsoft).",
      "priv.s2.li2": "Imagen de skin si decides subir una.",
      "priv.s2.li3": "Amistades, mensajes directos y presencia temporal en Social.",
      "priv.s3.h2": "3. APIs externas bajo demanda",
      "priv.s3.li1": "<strong>Microsoft y Mojang:</strong> autenticación OAuth 2.0 + PKCE, descarga del juego y skins públicas.",
      "priv.s3.li2": "<strong>Modrinth:</strong> búsqueda y descarga de modpacks, mods, texturas y shaders.",
      "priv.s3.li3": "<strong>GitHub Releases / Adoptium:</strong> avisos de versión y descarga opcional de Java Temurin.",
      "priv.s3.li4": "<strong>bytebin.lucko.me y catbox.moe:</strong> solo si decides compartir un modpack o subir una captura.",
      "priv.s4.h2": "4. Almacenamiento en este sitio web",
      "priv.s4.p": "Este sitio no carga anuncios ni analítica. Guarda <code>nebula_lang</code> en tu navegador para recordar el idioma. GitHub Pages sirve el sitio. La página de descargas consulta la API de GitHub para obtener la última versión. GitHub recibe la dirección IP y las cabeceras de estas solicitudes.",
      "priv.s5.h2": "5. Eliminación de datos y contacto",
      "priv.s5.p": "Puedes eliminar los archivos locales en cualquier momento o desinstalar la app. Para eliminar una cuenta Nebula opcional en Supabase, abre un issue en <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\" target=\"_blank\" rel=\"noopener\">GitHub Issues</a> (sin publicar contraseñas ni tokens)."
    },

    en: {
      "guide.p4": "First check the Java version selected for that instance. If the problem started after installing a mod, move it to quarantine and try again. Change one thing at a time. For help, provide the game, Java and loader versions. Leave out email addresses, personal paths and tokens.",
      "guide.h5": "04 · If the game closes",
      "guide.p3": "Close the game and choose the right instance in Inicio. Open Mundos, back up the world and keep another copy of the ZIP outside the instance folder. Check the archive for level.dat and your world data. Test the new version with a copy in a separate instance.",
      "guide.h4": "03 · Back up before upgrading",
      "guide.p2": "Open Mods in Explorar. Check the destination, game version and loader before selecting a file. A Forge mod may not run on Fabric even with the same Minecraft version. If the author requires another library, check its version too.",
      "guide.h3": "02 · Check the destination before installing",
      "guide.p1": "Ask which Minecraft version and mod loader the server uses. Open Instancias, select Nueva instancia, choose that combination and use a recognizable name such as “Friends · Fabric 1.21.1”. Create a separate Vanilla instance for a personal world without mods.",
      "guide.h2": "01 · Start with the server version",
      "guide.lead": "Keep your survival world separate from the one you play with friends, then test changes without risking the original save.",
      "guide.h1": "Two worlds, two setups",
      "desc.guide": "Create separate instances, choose compatible mods and protect your saves before updating in Nebula Launcher.",
      "title.guide": "Organize instances and back up worlds · Nebula Launcher",
      "guide.more": "Learn how to organize your instances →",
      "guide.link": "Instance guide",
      "dl.c2.p.linux": "Run this command in your downloads folder. Compare the result with the matching filename in <code>SHA256SUMS.txt</code>. Discard the file if the values differ.",
      "dl.c1.li2.linux": "Unlocked Secret Service for sessions and WebKitGTK 4.1 (Debian). AppImage may require FUSE 2.",
      "dl.c1.li1.linux": "Linux x86_64 with an X11 or Wayland desktop.",
      "dl.t4.d.linux": "Run NebulaSetup-linux-x86_64 --uninstall, delete the AppImage, or remove the .deb via your package manager.",
      "dl.t4.t.linux": "Uninstalling",
      "dl.t3.d.linux": "Saving sessions requires Secret Service.",
      "dl.t3.t.linux": "Private session",
      "dl.chmod": "After verifying the file, make it executable and open it.",
      "dl.btn.deb": "Debian package (.deb)",
      "dl.btn.image": "Download AppImage",
      "dl.btn.linux_setup": "Download setup wizard",
      "dl.btn.direct": "Direct downloads",
      "dl.box.desc.linux": "Installing means agreeing to the <a href=\"terms.html\">Terms & EULA</a> and <a href=\"privacy.html\">Privacy Policy</a>.",
      "dl.box.title.linux": "Nebula Launcher for Linux x86_64",
      "dl.fallback.note": "Check GitHub for available installers.",
      "dl.platforms": "Operating system",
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
      "footer.bottom_left": "© 2026 Nebula Studios · Maintained by fonduev",
      "footer.bottom_right": "GitHub Releases · Zero telemetry, zero ads",

      "title.index": "Nebula Launcher · Instances and mods for Minecraft Java",
      "desc.index": "Manage Minecraft Java Edition versions, mods, worlds and screenshots in Nebula Launcher, an independent open-source project.",
      "title.features": "Features — Nebula Launcher",
      "desc.features": "Isolated instances for 6 loaders, Modrinth browser, 3D Wardrobe, 2D editor, NBT servers, crash analyzer, and Adoptium Temurin Java.",
      "title.download": "Download Nebula Launcher",
      "desc.download": "Find the installers available from GitHub Releases and verify their integrity before installing Nebula Launcher.",
      "title.faq": "FAQ — Nebula Launcher",
      "desc.faq": "Answers about Minecraft license requirements, OAuth 2.0 + PKCE security, .minecraft isolation, updates, and support.",
      "title.terms": "Terms of Service & EULA — Nebula Launcher",
      "desc.terms": "Nebula Launcher Terms of Service, Minecraft EULA reference, and Mojang/Microsoft trademark notice.",
      "title.privacy": "Privacy Policy — Nebula Launcher",
      "desc.privacy": "How Nebula handles your sessions, profiles, game files and website preferences.",

      /* index.html */
      "guide.live.title": "05 · What you can change while playing",
      "guide.live.p": "In the desktop workshop beta, open Instances → Workshop → Nebula Client with the game closed. Install the client and a matching version of Fabric API. The beta targets Minecraft Java 1.21.11 and 26.x with Fabric.",
      "guide.live.steps": "Launch that instance from Nebula and return to the workshop. Wait for “En vivo” and toggle an indicator. Its row confirms whether it is active in game. Third-party mods must integrate this control. File changes in the Mods tab are queued until you close the game.",
      "gallery.open": "Enlarge screenshot",
      "gallery.close": "Close",
      "gallery.prev": "Previous",
      "gallery.next": "Next",
      "gallery.views": "Launcher views",
      "gallery.home": "Home · Nebula Launcher (Windows & Linux)",
      "shot.workshop": "Workshop with installed mods and the Modrinth catalog",
      "shot.client": "Nebula Client switches and HUD preview",
      "shot.instances": "Minecraft instances and their versions",
      "shot.discover": "Modrinth content browser",
      "shot.wardrobe": "Wardrobe with a 3D skin preview",
      "shot.servers": "Instance servers",
      "shot.stats": "Launcher statistics",
      "shot.settings": "Launcher preferences",

      "idx.hero.pill": "Independent open-source launcher",
      "idx.hero.h1": "Your worlds. Your mods.",
      "idx.hero.lead": "Keep your Minecraft Java games in separate instances. Switch versions, install mods and keep each world’s settings intact.",
      "idx.hero.cta_dl": "View downloads",
      "idx.hero.cta_gh": "Explore the workshop",
      "idx.hero.meta": "Ad-free · No telemetry",
      "idx.hero.img_alt": "Nebula Launcher main view showing the active version panorama, 3D skin viewer, and quick actions.",
      "idx.hero.note": "<strong>Official Microsoft sign-in is live.</strong> Playing requires a Microsoft account with a verified Minecraft Java Edition license.",

      "idx.sc.label": "Inside Nebula",
      "idx.sc.h2": "Set up your next game",
      "idx.sc.p": "Explore the desktop app for Windows and Linux. Select any screenshot to enlarge it.",
      "idx.sc.t1": "Mod workshop",
      "idx.sc.t2": "Instances",
      "idx.sc.t3": "3D Wardrobe",
      "idx.sc.t4": "Nebula Client",

      "idx.sc.p1.tag": "Modpack workshop",
      "idx.sc.p1.h3": "Try a mod without losing the rest",
      "idx.sc.p1.p": "Search Modrinth alongside the mods already installed in this instance.",
      "idx.sc.p1.li1": "Filter by game version/loader and resolve dependencies.",
      "idx.sc.p1.li2": "Disable files without deleting them.",
      "idx.sc.p1.li3": "Update mods with backup and rollback before launching.",

      "idx.sc.p2.tag": "Instances",
      "idx.sc.p2.h3": "Switch versions without mixing worlds",
      "idx.sc.p2.p": "Vanilla, Fabric, Quilt, Forge, NeoForge, and OptiFine in separate folders with dedicated mods, worlds, and Java.",
      "idx.sc.p2.li1": "Import from .minecraft, Modrinth, Prism, or CurseForge.",
      "idx.sc.p2.li2": "Mod quarantine and safe .mrpack, ZIP, or Server Pack export.",
      "idx.sc.p2.li3": "Version picker before installing any modpack.",

      "idx.sc.p3.tag": "3D Wardrobe",
      "idx.sc.p3.h3": "Edit your skin and inspect each layer",
      "idx.sc.p3.p": "Drop in 64×64 or 64×32 skins, paint per body region with zoom, and preview instantly in 3D.",
      "idx.sc.p3.li1": "Brush, eraser, zone-bounded fill, and eyedropper.",
      "idx.sc.p3.li2": "Undo/redo history and per-layer visibility toggles.",
      "idx.sc.p3.li3": "Upload to your Mojang profile with a verified Microsoft account.",

      "idx.sc.p4.tag": "In development · Fabric",
      "idx.sc.p4.h3": "Switch modules while playing",
      "idx.sc.p4.p": "Nebula Client is designed to toggle compatible modules from the workshop and confirm their state in the game.",
      "idx.sc.p4.li1": "FPS, coordinates and local time.",
      "idx.sc.p4.li2": "The HUD requires Fabric API.",
      "idx.sc.p4.li3": "Regular JAR files need a restart.",

      /* Bento */
      "idx.b.label": "Engineering",
      "idx.b.h2": "What Nebula installs on your computer",
      "idx.b.p": "The launcher, instances and Java runtimes are managed separately.",

      "idx.b1.h3": "NebulaSetup wizards (Windows & Linux)",
      "idx.b1.p": "Built with Rust and Tauri 2 using installers verified via SHA-256 and Ed25519 signatures. Installer size excludes game files, Java, and the mods you add later.",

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
      "idx.oa.s4.h3": "Protected sessions",
      "idx.oa.s4.p": "Windows uses DPAPI. On Linux, Nebula saves sessions only when Secret Service is unlocked.",
      "idx.oa.f1.t": "Zero passwords",
      "idx.oa.f1.d": "The launcher never prompts for or stores your Microsoft password.",
      "idx.oa.f2.t": "Zero third parties",
      "idx.oa.f2.d": "Tokens travel strictly between your PC and Microsoft/Mojang.",
      "idx.oa.f3.t": "Optional Nebula Account",
      "idx.oa.f3.d": "Profile, friends and chat in the cloud. Microsoft verifies your game license.",

      "idx.cta.h2": "Choose how to install Nebula.",
      "idx.cta.p": "Check the size, date and SHA-256 checksum of the published version.",
      "idx.cta.btn1": "View downloads",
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
      "feat.r1.li3": "Optional Fabric FPS pack and export (.mrpack, ZIP, CurseForge, Prism, and Server Pack).",
      "feat.r2.tag": "Modrinth",
      "feat.r2.h2": "Built-in browser with version picker",
      "feat.r2.p": "Search modpacks, mods, resource packs, and shaders by game version and loader with live cancellation.",
      "feat.r2.li1": "Automatic dependency resolution and SHA-512/SHA-1 checks.",
      "feat.r2.li2": "Import from .minecraft, Modrinth, Prism, CurseForge, <code>.mrpack</code>, and <code>.zip</code>.",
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
      "feat.r5.li2": "Export sanitized diagnostics (<code>.zip</code> without emails or tokens) and preview cleanup first.",
      "feat.r5.li3": "Never touches <code>saves/</code>, <code>mods/</code>, or <code>config/</code>.",
      "feat.r6.tag": "Settings & Java",
      "feat.r6.h2": "Adoptium Temurin and explicit consent",
      "feat.r6.p": "Choose which Java each instance uses and control every optional system preference.",
      "feat.r6.li1": "On-demand Temurin 8/17/21/25 downloads verified by SHA-256.",
      "feat.r6.li2": "GPU registry preference disabled by default (opt-in).",
      "feat.r6.li3": "Optional Mesa3D compatibility with Disable and Uninstall.",
      "feat.extra.label": "Extras",
      "feat.extra.h2": "Thoughtful desktop details.",
      "feat.e1.h3": "Social & optional profile linking",
      "feat.e1.p": "Friends, toggleable activity visibility, real-time chat over Supabase, and optional public profile linking (UUID/name without Microsoft tokens).",
      "feat.e2.h3": "Onboarding, Ctrl+K & tray",
      "feat.e2.p": "3-step onboarding wizard, <code>Ctrl+K</code> command palette, <code>--launch-instance</code>, and system tray controls.",
      "feat.cta.h2": "Download the official binary.",
      "feat.cta.p": "Built automatically on GitHub Actions with verifiable SHA-256 checksum.",
      "feat.cta.btn": "Go to Downloads",

      /* download.html */
      "dl.hero.label": "Downloads",
      "dl.hero.h1": "Download Nebula Launcher",
      "dl.hero.p": "Choose a package from the latest GitHub release. Check its SHA-256 checksum before opening it.",
      "dl.status.loading": "Checking GitHub Releases…",
      "dl.status.live": "Published release",
      "dl.status.fallback": "Could not load the latest release",
      "dl.box.title": "Nebula Launcher (Windows x64)",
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
      "dl.c2.p": "Open PowerShell in the downloads folder and run the command. Compare the result to the matching file in <code>SHA256SUMS.txt</code>. Discard it if the values differ.",
      "dl.note": "<strong>Windows SmartScreen:</strong> Nebula Launcher is open-source software and the installer does not yet have a commercial code signing certificate, so Windows SmartScreen may show a preventive warning (<em>&ldquo;More info → Run anyway&rdquo;</em>). Before running it, you can verify its integrity by downloading <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/releases/latest/download/SHA256SUMS.txt\" target=\"_blank\" rel=\"noopener\">SHA256SUMS.txt</a>, running <code>Get-FileHash NebulaSetup.exe -Algorithm SHA256</code>, and inspecting the <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher\" target=\"_blank\" rel=\"noopener\">source code on GitHub</a>.",
      "dl.linux_note": "<strong>Linux (NebulaSetup, AppImage &amp; .deb):</strong> run <code>NebulaSetup-linux-x86_64</code> for user-space installation (no <code>sudo</code>) with automatic SHA-256 and Ed25519 verification (<code>--uninstall</code> to remove), or install <code>.AppImage</code> / <code>.deb</code> (<code>sudo apt install ./Nebula.Launcher_*.deb</code> if FUSE 2 is unavailable).",

      /* faq.html */
      "faq.hero.label": "Support",
      "faq.hero.h1": "Frequently asked questions",
      "faq.hero.p": "Straight answers about licensing, OAuth security, isolation, and maintenance.",
      "faq.q1": "Do I need to own Minecraft?",
      "faq.a1": "Yes, always. Playing Minecraft requires an official Microsoft account that owns Minecraft Java Edition and complies with the <a href=\"https://www.minecraft.net/en-us/eula\" target=\"_blank\" rel=\"noopener\">Minecraft EULA</a>. Production builds enforce verified ownership.",
      "faq.q2": "Is it safe to sign in with Microsoft?",
      "faq.a2": "Sign-in uses OAuth 2.0 with PKCE in your browser. Nebula never asks for your Microsoft password. Windows protects sessions with DPAPI. On Linux, Nebula saves sessions only when Secret Service is unlocked.",
      "faq.q3": "How does Microsoft sign-in work?",
      "faq.a3": "Official Microsoft sign-in is live and verifies your Minecraft Java Edition license in your browser. Creating a Nebula Account is optional and does not unlock the game.",
      "faq.q4": "Does it touch my .minecraft folder?",
      "faq.a4": "No. Every instance, mod, world, and screenshot lives in an isolated directory; your original <code>%APPDATA%/.minecraft</code> remains untouched.",
      "faq.q5": "What is a Nebula Account?",
      "faq.a5": "An optional companion profile on Supabase for profile customization, friends, real-time chat, and optional public profile linking (UUID/name without uploading Microsoft tokens). It never replaces your Microsoft account.",
      "faq.q6": "How does it update?",
      "faq.a6": "Windows and AppImage builds (including NebulaSetup installs) check and install signed updates from Settings. For Debian (.deb) packages, update by installing the new version via your package manager.",
      "faq.q7": "How do I uninstall or report a bug?",
      "faq.a7": "On Windows, remove Nebula Launcher in Settings → Apps. On Linux, run <code>NebulaSetup-linux-x86_64 --uninstall</code>, delete the AppImage, or remove the .deb package. Back up your worlds first and report bugs on <a href=\"https://github.com/fonduev/Rust-Nebula-Launcher/issues\">GitHub Issues</a>.",
      "faq.q8": "How does offline mode work?",
      "faq.a8": "After signing in and preparing your instance once online, enable Offline mode from Home or Settings to play singleplayer and LAN worlds while keeping your player profile.",

      /* terms.html */
      "terms.hero.label": "Legal",
      "terms.hero.h1": "Terms of Service & EULA",
      "terms.hero.p": "Last updated: December 31, 2026.",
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
      "terms.s2.li1": "<strong>Microsoft account (required to play).</strong> Sign-in uses OAuth 2.0 and PKCE in the browser. Windows protects sessions with DPAPI. On Linux, Nebula saves sessions only when Secret Service is unlocked.",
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
      "priv.hero.p": "Last updated: December 31, 2026.",
      "priv.toc.title": "Contents",
      "priv.toc.1": "Commitment",
      "priv.toc.2": "Local data and sessions",
      "priv.toc.3": "Nebula Account",
      "priv.toc.4": "External APIs",
      "priv.toc.5": "Website",
      "priv.toc.6": "Contact",
      "priv.callout": "<strong>Zero telemetry, zero ads, zero data selling.</strong> Nebula Launcher does not collect usage analytics or track your browsing.",
      "priv.s1.h2": "1. Microsoft Auth & Local Data",
      "priv.s1.p": "Microsoft login runs in your browser via OAuth 2.0 + PKCE. The launcher never sees your password or sends Microsoft tokens to third parties. Everything stays on your PC:",
      "priv.s1.li1": "Windows encrypts Microsoft and Nebula tokens with DPAPI in <code>vault/*.dpapi</code>. On Linux, Nebula only uses the desktop keyring (Secret Service). If it is locked or unavailable, the session is not saved. Removing an account in Settings deletes its saved session.",
      "priv.s1.li2": "<code>config.json</code>: local settings (RAM, JVM flags, language, explicit GPU toggle).",
      "priv.s1.li3": "<code>accounts.json</code>, <code>stats.json</code>, and on-demand diagnostics exports (<code>.zip</code> sanitized to redact user paths, emails, and tokens).",
      "priv.s2.h2": "2. Optional Nebula Account (Supabase)",
      "priv.s2.p": "Only if you create an optional Nebula Account (profile and social features), Supabase stores (using only the public <em>publishable key</em>):",
      "priv.s2.li1": "Email address, profile name, and optional public link metadata (UUID and username, never Microsoft tokens).",
      "priv.s2.li2": "Skin image if you choose to upload one.",
      "priv.s2.li3": "Friendships, direct messages, and temporary Social presence.",
      "priv.s3.h2": "3. External APIs On Demand",
      "priv.s3.li1": "<strong>Microsoft & Mojang:</strong> OAuth 2.0 + PKCE authentication, game downloads, and public skins.",
      "priv.s3.li2": "<strong>Modrinth:</strong> searching and downloading modpacks, mods, resource packs, and shaders.",
      "priv.s3.li3": "<strong>GitHub Releases / Adoptium:</strong> release notifications and optional Java Temurin downloads.",
      "priv.s3.li4": "<strong>bytebin.lucko.me & catbox.moe:</strong> only when you click share modpack or upload screenshot.",
      "priv.s4.h2": "4. Website Storage",
      "priv.s4.p": "This site loads no ads or analytics. It saves <code>nebula_lang</code> in your browser to remember the language. GitHub Pages serves the site. The download page requests the latest release from the GitHub API. GitHub receives your IP address and request headers.",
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

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && drawer.classList.contains("is-open")) {
        toggle.setAttribute("aria-expanded", "false");
        drawer.classList.remove("is-open");
        toggle.focus();
      }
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

  function initGallery() {
    var shots = Array.from(document.querySelectorAll('main img[src*=".webp"]'));
    if (!shots.length || !window.HTMLDialogElement) return;
    var viewer = document.createElement("dialog");
    viewer.className = "viewer";
    viewer.setAttribute("aria-labelledby", "viewer-caption");
    viewer.innerHTML =
      '<div class="viewer-bar"><span id="viewer-caption"></span>' +
      '<button type="button" data-close autofocus data-i18n="gallery.close"></button></div>' +
      '<img class="viewer-shot" alt="">' +
      '<div class="viewer-bar" data-pager><button type="button" data-prev data-i18n="gallery.prev"></button>' +
      '<output></output><button type="button" data-next data-i18n="gallery.next"></button></div>';
    document.body.appendChild(viewer);
    viewer.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.dataset.i18n);
    });
    var position = 0;
    var image = viewer.querySelector("img");
    function select(i) {
      position = (i + shots.length) % shots.length;
      var shot = shots[position];
      image.src = shot.src;
      image.alt = shot.alt;
      viewer.querySelector("#viewer-caption").textContent = shot.alt;
      viewer.querySelector("output").textContent = (position + 1) + " / " + shots.length;
    }
    viewer.querySelector("[data-pager]").hidden = shots.length < 2;
    viewer.querySelector("[data-close]").onclick = function () { viewer.close(); };
    viewer.querySelector("[data-prev]").onclick = function () { select(position - 1); };
    viewer.querySelector("[data-next]").onclick = function () { select(position + 1); };
    viewer.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        ev.preventDefault();
        select(position + (ev.key === "ArrowLeft" ? -1 : 1));
      }
    });
    viewer.addEventListener("click", function (ev) {
      if (ev.target === viewer) viewer.close();
    });
    shots.forEach(function (shot, index) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "view-shot";
      button.setAttribute("aria-haspopup", "dialog");
      var label = document.createElement("span");
      label.className = "view-label";
      label.dataset.i18n = "gallery.open";
      label.textContent = t("gallery.open");
      shot.replaceWith(button);
      button.append(label, shot);
      button.onclick = function () {
        select(index);
        viewer.showModal();
      };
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
    document.documentElement.classList.add("with-motion");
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

  var requestedPlatform = /linux/i.test(navigator.platform || navigator.userAgent)
    && !/android/i.test(navigator.userAgent) ? "linux" : "windows";

  function renderDownloadRelease(data) {
    var box = document.getElementById("release-box");
    if (!box) return;
    var assets = data && data.tag_name && Array.isArray(data.assets) ? data.assets : [];
    function asset(pattern) {
      return assets.find(function (a) {
        return a && pattern.test(a.name) && typeof a.browser_download_url === "string"
          && a.browser_download_url.startsWith(GITHUB_RELEASES_URL + "/download/");
      });
    }

    var linuxSetup = asset(/^NebulaSetup-linux-x86_64$/i);
    var image = asset(/\.AppImage$/i);
    var deb = asset(/\.deb$/i);
    var bootstrap = asset(/^NebulaSetup\.exe$/i);
    var nsis = asset(/-setup\.exe$/i);
    var sums = asset(/^SHA256SUMS\.txt$/i);
    var hasLinux = !!(linuxSetup || image || deb);
    var hasWindows = !!(bootstrap || nsis);
    var linux = hasLinux && (requestedPlatform === "linux" || !hasWindows);
    var platform = linux ? "linux" : "windows";
    var primary = linux ? linuxSetup || image || deb : bootstrap || nsis;
    var secondary = linux ? (linuxSetup ? deb || image : image && deb) : bootstrap && nsis;

    document.getElementById("dl-platforms").hidden = !hasLinux || !hasWindows;
    document.querySelectorAll("[data-platform]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.platform === platform));
    });
    document.querySelectorAll("[data-linux-key]").forEach(function (el) {
      var key = linux ? el.dataset.linuxKey : el.dataset.i18n || el.dataset.i18nHtml;
      if (el.hasAttribute("data-i18n-html")) el.innerHTML = t(key);
      else el.textContent = t(key);
    });
    var status = document.getElementById("dl-status");
    status.textContent = t(primary ? "dl.status.live" : "dl.status.fallback");
    status.className = primary ? "pill pill-ok" : "pill";
    document.getElementById("dl-version").textContent = primary ? data.tag_name : "—";
    document.getElementById("dl-date").textContent = primary ? formatDateLocale(data.published_at) : "—";
    document.getElementById("dl-size").textContent = formatMiB(primary && primary.size);
    var btn = document.getElementById("dl-primary-btn");
    btn.href = primary ? primary.browser_download_url : GITHUB_RELEASES_URL;
    btn.textContent = t(!primary ? "dl.btn.primary_fallback" : linux
      ? linuxSetup ? "dl.btn.linux_setup" : image ? "dl.btn.image" : "dl.btn.deb"
      : bootstrap ? "dl.btn.bootstrap" : "dl.btn.classic_nsis");
    var alt = document.getElementById("dl-secondary-btn");
    alt.hidden = !secondary;
    alt.href = secondary ? secondary.browser_download_url : GITHUB_RELEASES_URL;
    alt.textContent = secondary ? t(linux
      ? secondary === image ? "dl.btn.image" : "dl.btn.deb"
      : "dl.btn.classic_nsis") : "";
    var altImg = document.getElementById("dl-alt-image-btn");
    if (altImg) {
      altImg.hidden = !(linux && linuxSetup && image && secondary !== image);
      altImg.href = image ? image.browser_download_url : GITHUB_RELEASES_URL + "/latest";
    }
    var checksum = document.getElementById("dl-checksum-btn");
    checksum.hidden = !primary || !sums;
    checksum.href = sums ? sums.browser_download_url : GITHUB_RELEASES_URL;
    document.getElementById("dl-filename").textContent = primary ? primary.name : t("dl.fallback.note");
    var chmod = document.getElementById("dl-chmod");
    chmod.hidden = !linux || !(linuxSetup || image);
    if (linux && linuxSetup) chmod.querySelector("code").textContent = "chmod +x " + linuxSetup.name + " && ./" + linuxSetup.name;
    else if (linux && image) chmod.querySelector("code").textContent = "chmod +x ./" + image.name;
    document.getElementById("dl-verify").textContent = linux
      ? "sha256sum ./" + primary.name
      : "Get-FileHash -Algorithm SHA256 .\\" + (primary ? primary.name : "NebulaSetup.exe");
    document.getElementById("dl-verify-card").hidden = !primary || !sums;
  }

  function initDownloadInfo() {
    if (!document.getElementById("release-box")) return;
    document.querySelectorAll("[data-platform]").forEach(function (button) {
      button.addEventListener("click", function () {
        requestedPlatform = button.dataset.platform;
        renderDownloadRelease(latestReleaseCache);
      });
    });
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
  initGallery();
  initFaq();
  initReveal();
  initDownloadInfo();
})();

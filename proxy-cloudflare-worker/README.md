# Proxy gratuito de CurseForge para Nebula Launcher (Cloudflare Worker)

Este Worker actúa como proxy intermedio para que la API key de CurseForge **nunca** viaje en el binario del launcher ni en `Settings`.

## Estado actual: BLOQUEADO (falta API key del propietario)
El código del Worker está listo, pero no se ha desplegado ni probado contra `api.curseforge.com` porque falta:
1. Una API key oficial de CurseForge for Studios (`https://console.curseforge.com/`).
2. Una cuenta gratuita de Cloudflare (plan Workers Free: 100.000 req/día).

## Endpoints permitidos (allowlist estricta `GET`)
- `GET /health`
- `GET /v1/mods/search?gameId=432&classId=4471&searchFilter={q}&pageSize={n}`
- `GET /v1/mods/{projectId}/files`
- `GET /v1/mods/{projectId}/files/{fileId}`

## Pasos para desplegar cuando tengas la key
```bash
cd proxy-cloudflare-worker
npm install -g wrangler
wrangler login
wrangler secret put CURSEFORGE_API_KEY
wrangler deploy
```

Luego apunta el launcher a la URL desplegada (`https://nebula-curseforge-proxy.<tu-subdominio>.workers.dev`) mediante la variable de entorno o constante de proxy HTTPS en `src-tauri/src/core/curseforge.rs`.

## Seguridad
- No se commitea ninguna API key ni en `worker.js` ni en `wrangler.toml`.
- El Worker solo reenvía `GET` sobre la allowlist numérica y agrega `Cache-Control: public, max-age=120`.
- **Pendiente**: desplegar en Cloudflare y conectar `search_curseforge` al dominio del Worker una vez entregada la API key.

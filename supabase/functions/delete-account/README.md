# Supabase Edge Functions — Nebula Launcher

## `delete-account`

Deletes the **currently authenticated** Nebula Account from Supabase (`nebula-skins`, `nebula_messages`, `nebula_friendships`, `nebula_profiles`, and `auth.users`). The desktop client never embeds `service_role`; it only sends the user's own JWT.

### Deploy

```bash
supabase login
supabase link --project-ref ibhwxysnepzfyuotsoxg
supabase functions deploy delete-account
```

Supabase automatically injects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` into the Edge Function runtime.

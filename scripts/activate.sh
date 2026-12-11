#!/usr/bin/env bash
set -euo pipefail
: "${SUPABASE_ACCESS_TOKEN:?Credencial de implantação do Supabase ausente}"
: "${SUPABASE_DB_PASSWORD:?Senha do banco ausente}"
: "${GEMINI_API_KEY:?Chave do Gemini ausente}"
: "${JORNADA_CASE_KEY:?Chave do catálogo ausente}"
: "${SUPABASE_PROJECT_REF:?Referência do projeto ausente}"
: "${SUPABASE_PUBLISHABLE_KEY:?Chave publicável ausente}"

supabase_cli() { npx --yes supabase "$@"; }
supabase_cli link --project-ref "$SUPABASE_PROJECT_REF"
supabase_cli db push
curl --fail --silent --show-error --request PATCH \
  --url "https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF}/config/auth" \
  --header "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}" \
  --header "Content-Type: application/json" \
  --data '{"external_anonymous_users_enabled":true}' --output /dev/null

secret_file=$(mktemp)
trap 'rm -f "$secret_file"' EXIT
printf 'JORNADA_CASE_KEY=%s\nGEMINI_API_KEY=%s\n' "$JORNADA_CASE_KEY" "$GEMINI_API_KEY" > "$secret_file"
supabase_cli secrets set --project-ref "$SUPABASE_PROJECT_REF" --env-file "$secret_file"
supabase_cli functions deploy jornada --project-ref "$SUPABASE_PROJECT_REF" --use-api --no-verify-jwt

node --input-type=module <<'JS'
import { writeFileSync } from "node:fs";
const { SUPABASE_PROJECT_REF, SUPABASE_PUBLISHABLE_KEY } = process.env;
const config = {supabaseUrl: "https://" + SUPABASE_PROJECT_REF + ".supabase.co", supabaseKey: SUPABASE_PUBLISHABLE_KEY};
writeFileSync("config.js", "export const config = " + JSON.stringify(config, null, 2) + ";\n");
JS

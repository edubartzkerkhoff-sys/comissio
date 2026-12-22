interface ErrorLike {
  code?: string;
  message?: string;
}

/** Traduz erros do Supabase/Postgres em mensagens que o usuário consegue agir. */
export function friendlyError(err: unknown): string {
  const e = (typeof err === "object" && err !== null ? err : {}) as ErrorLike;
  const message = e.message ?? (typeof err === "string" ? err : "");

  if (message === "CONFIG_AUSENTE") {
    return "O app ainda não tem as chaves do Supabase. Crie o arquivo .env (veja .env.example) e reinicie o servidor.";
  }
  if (/invalid login credentials/i.test(message)) return "E-mail ou senha incorretos.";
  if (/email not confirmed/i.test(message)) return "E-mail ainda não confirmado. Confirme o usuário no painel do Supabase.";
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return "Não foi possível falar com o Supabase. Verifique a internet e a URL no arquivo .env.";
  }

  if (/queue_enabled|post_times|queued_price_cents|send_attempts/.test(message)) {
    return "Falta aplicar a migration 7 (20261222000007_publication_schedule.sql) no Supabase.";
  }

  switch (e.code) {
    case "42P01":
      return "Tabela não encontrada: as migrations ainda não foram aplicadas neste banco.";
    case "42703":
      return "Coluna não encontrada: falta aplicar a migration 2 (20261219000002_affiliate_program_compliance.sql).";
    case "42883":
    case "PGRST202":
      return "Função não encontrada: falta aplicar a migration 3 (20261219000003_manual_product_entry.sql) no Supabase.";
    case "22023":
      return message || "Valor inválido.";
    case "42501":
      return "Sem permissão para esta operação (política de segurança do banco).";
    case "23505":
      return "Já existe um registro igual a este.";
    case "23514":
      return message || "A regra de conformidade do banco recusou esta operação.";
    case "23503":
      return "Este registro está ligado a outros dados e não pode ser removido ou alterado assim.";
    case "PGRST301":
    case "PGRST303":
      return "Sua sessão expirou. Entre novamente.";
    default:
      return message || "Ocorreu um erro inesperado.";
  }
}

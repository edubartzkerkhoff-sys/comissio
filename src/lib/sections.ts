/** Seções do menu que ainda não têm tela própria. Cada uma diz claramente em que fase será construída. */
export interface SectionInfo {
  title: string;
  phase: string;
  description: string;
  upcoming: string[];
}

export const SECTIONS: Record<string, SectionInfo> = {
  publicacoes: {
    title: "Publicações",
    phase: "Fase 4",
    description: "Fila, agenda e histórico de publicações, somente em canais públicos e com mídia aprovada.",
    upcoming: ["Fila e agendamento", "Histórico e erros", "Fluxo assistido para canais sem API"],
  },
  relatorios: {
    title: "Relatórios",
    phase: "Fase 5",
    description: "Resultados por período, produto, categoria e canal.",
    upcoming: ["Receita por período", "Melhor categoria, canal e produto", "Comparação entre períodos"],
  },
  ia: {
    title: "Inteligência artificial",
    phase: "Fase 3",
    description: "Geração de textos por canal, com validação contra os dados reais da oferta e controle de custo.",
    upcoming: ["Textos para Telegram, WhatsApp, Instagram e Facebook", "Validador: preços e descontos do texto = dados da oferta", "Consumo e limite mensal"],
  },
  automacoes: {
    title: "Automações",
    phase: "Fase 1",
    description: "Rotinas agendadas, fila de tarefas, logs e alertas de falha.",
    upcoming: ["Atualização periódica de preços", "Reavaliação de ofertas", "Logs e retentativas"],
  },
};

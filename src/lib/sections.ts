/** Seções do menu que ainda não têm tela própria. Cada uma diz claramente em que fase será construída. */
export interface SectionInfo {
  title: string;
  phase: string;
  description: string;
  upcoming: string[];
}

export const SECTIONS: Record<string, SectionInfo> = {
  links: {
    title: "Links de afiliados",
    phase: "Fase 2",
    description: "Fila de ofertas aprovadas que precisam de link. Os links são gerados no gerador oficial e colados aqui, sem alteração.",
    upcoming: ["Lista de aprovadas sem link", "Colar e validar link gerado", "Controle de links expirados"],
  },
  publicacoes: {
    title: "Publicações",
    phase: "Fase 4",
    description: "Fila, agenda e histórico de publicações, somente em canais públicos e com mídia aprovada.",
    upcoming: ["Fila e agendamento", "Histórico e erros", "Fluxo assistido para canais sem API"],
  },
  comissoes: {
    title: "Comissões",
    phase: "Fase 5",
    description: "Vendas e comissões lançadas a partir do painel do afiliado. Estimativas nunca se misturam com valores confirmados.",
    upcoming: ["Lançar vendas e comissões", "Status: em revisão, aprovada, recusada, cancelada", "Conciliação com produtos e canais"],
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

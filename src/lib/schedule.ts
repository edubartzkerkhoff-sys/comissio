// Mesma lógica de horários usada pelo agendador (Edge Function), para a tela mostrar exatamente o que ele fará.
export { DEFAULT_POST_TIMES, dueSlot, nextSlot, parsePostTimes } from "../../supabase/functions/telegram-scheduler/schedule";
export { channelBlockReason } from "../../supabase/functions/telegram-scheduler/logic";

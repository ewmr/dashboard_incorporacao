/* Referências do ClickUp usadas pela área da GPI (briefing, seção 1). */

export const TEAM = "9013344143";
export const TIPO_ETAPA = 1004; // custom_item_id do tipo de tarefa "Etapa"

/* Até autorização explícita, a área da GPI e a rotina olham SOMENTE estas listas.
   Lista de teste: "Cronograma para testes PMO", no espaço "INC | 📆 Cronogramas Make It". */
export const LISTAS_PADRAO = { "901321778134": { nome: "Cronograma para testes PMO", empresa: "makeit" } };

export const CAMPOS = {
  predecessoras: "8930bf39-a9af-4c94-9a12-0e416f6f8a93",        // 🔗 Predecessoras (pessoas / área da GPI)
  predecessorasLeitura: "286f87fc-bd09-4c6b-a503-ed9334dc868b", // 🔗 Predecessoras (leitura) — só a rotina
  codigo: "1a4d1964-1f3b-44c9-83ed-92a31741656e",               // 🗓️ Código tarefa — somente leitura
  semanaPassada: "943f0c3a-a967-4bd5-8838-b9534e672bcc",        // Data Semana Passada
  lbFim: "aa589ee0-8706-4d52-8146-f69dd117c65f",                // 🗓️ LB data de término — somente leitura
  setor: "3ae0bace-da1d-4444-a177-3646d8d52894",                // Dep. p/ Gantt
  marco: "76d8f7b4-c8c8-406c-94b0-0abd9933143f",                // 🗓️ Marco (caixa de seleção)
  duracao: "a0175d30-acb0-431e-a633-19a527dcf051",              // ⏱️ Duração (GPI): "15d" corridos, "15du" úteis
};

/* Campos que nunca podem ser alterados (briefing, seção 0). A escrita (Pacote 3) recusa qualquer um deles. */
export const CAMPOS_PROIBIDOS = new Set([CAMPOS.codigo, CAMPOS.lbFim, "LB data inicial"]);
export const NOMES_PROIBIDOS = [/^🗓️\s*LB data/i, /^BASELINE_/i, /Código tarefa/i, /^Classes datas Marco/i];

/* Cota da API do ClickUp: o plano Business permite 100 chamadas por minuto por token, e o token é
   compartilhado com as rotinas do GitHub Actions e com o uso do Claude. O Worker usa no máximo 30. */
export const CHAMADAS_POR_MINUTO = 30;

/** Listas permitidas: a variável LISTAS_PERMITIDAS ("id:empresa,id:empresa") substitui o padrão. */
export function listasPermitidas(env = {}) {
  const v = (env.LISTAS_PERMITIDAS || "").trim();
  if (!v) return LISTAS_PADRAO;
  const out = {};
  for (const par of v.split(",")) {
    const [id, empresa] = par.trim().split(":");
    if (/^\d+$/.test(id || "")) out[id] = { nome: LISTAS_PADRAO[id]?.nome || id, empresa: empresa || "makeit" };
  }
  return out;
}

/** Tipos de tarefa tratados como Etapa: ETAPA_TIPOS ("1004,1002") substitui o padrão (1004, "Etapa"). */
export function tiposEtapa(env = {}) {
  const v = String(env.ETAPA_TIPOS || "").split(",").map(x => +x.trim()).filter(Boolean);
  return v.length ? v : [TIPO_ETAPA];
}

/* Desenvolvimento local: carrega a semente da lista de teste (dev/semente-lista-teste.json, fora do git)
   num D1 local e roda a rotina com um ClickUp simulado. Nada sai desta máquina.
   Uso: npm run db:local && node dev/carrega-semente.mjs */
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import { Store } from "../src/store.js";
import { rodarRotina } from "../src/rotina.js";
import { CAMPOS } from "../src/config.js";
import { diaDeMs, somaDias, diaDaSemana } from "../src/motor.js";

const LISTA = "901321778134";
const base = JSON.parse(readFileSync(new URL("./semente-lista-teste.json", import.meta.url)));
const env = { ETAPA_TIPOS: "1004,1002", CAMPO_DURACAO: CAMPOS.duracao };

/* vínculos de exemplo, só no banco local, para as telas terem o que mostrar */
const VINCULOS = {
  "86acvkm8n": "86acvkm87",                     // Ensaios Iniciais depois do Briefing
  "86acvkmcb": "86acvkm87 TI 2d",               // Estudo de Viabilidade Inicial
  "86acvkmkz": "86acvkmcb TI 3du",              // Comitê de Due, 3 dias úteis depois
  "86acvkmma": "86acvkmkz; 86acvkm8n TT",       // Fim da Due
  "86acvkmka": "86acvkm87; zzzzz; 86acvkmcb XX",// com erros de propósito
  "86acvkmjp": "86acvkmjb",                     // subtarefa depois de subtarefa
};
const comVinculos = base.map(t => VINCULOS[t.id]
  ? { ...t, custom_fields: [...t.custom_fields, { id: CAMPOS.predecessoras, value: VINCULOS[t.id] }] } : t);

const proxy = await getPlatformProxy({ persist: { path: ".wrangler/state/v3" } });
const db = proxy.env.DB, store = new Store(db);
for (const t of ["auditoria", "feriados_log", "feriados", "previas", "fotos", "execucoes"]) await db.prepare(`DELETE FROM ${t}`).run();

/* fotografia da segunda-feira anterior: algumas datas um pouco antes, para a comparação semanal */
const hoje = diaDeMs(Date.now());
let seg = somaDias(hoje, -((diaDaSemana(hoje) + 6) % 7)); if (seg === hoje) seg = somaDias(seg, -7);
const recuo = new Set(["86acvkmjp", "86acvkmby", "86acvkmd7", "86acvkmdr"]);
const antes = comVinculos.map(t => recuo.has(t.id) ? { ...t, due_date: String(+t.due_date - 6 * 864e5) } : t);
const cli = dados => ({ chamadas: 0, async tarefasDaLista() { this.chamadas++; return dados; } });
await rodarRotina(env, store, { origem: "cron", cliente: cli(antes) });
const quando = new Date(Date.parse(seg + "T12:00:00Z")).toISOString();
await db.prepare("UPDATE fotos SET quando = ?, dia = ? WHERE id = (SELECT MAX(id) FROM fotos)").bind(quando, seg).run();
await db.prepare("UPDATE previas SET quando = ? WHERE execucao = (SELECT MAX(id) FROM execucoes)").bind(quando).run();
await db.prepare("UPDATE execucoes SET inicio = ?, fim = ? WHERE id = (SELECT MAX(id) FROM execucoes)").bind(quando, quando).run();

const r = await rodarRotina(env, store, { origem: "manual", quem: "dev@localhost", cliente: cli(comVinculos) });
console.log("rotina:", r.status, JSON.stringify(r.resumo?.[LISTA] || r.erro));
await proxy.dispose();

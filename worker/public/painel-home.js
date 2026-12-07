/* Contas da página inicial, sem DOM (testadas em Node). Entrada: os dados do Registro de Desvios de cada empresa
   (registro/dados-<empresa>.json, gerados pela rotina diária das 06h17): cronogramas, Etapas com subtarefas, LB,
   término da semana passada ("pre") e os registros de desvio. */

const FECHADO = new Set(["done", "closed"]);
export const fechada = e => FECHADO.has(e.stType);
const dif = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
const etapasDe = dados => dados.flatMap(d => (d.listas || []).flatMap(l => (l.etapas || []).map(e => ({ ...e, lista: l.id, listaNome: l.short || l.name, co: d.co }))));
const registrosDe = dados => dados.flatMap(d => (d.registros || []).map(r => ({ ...r, co: d.co })));
/** Datas de reunião (dia dos registros), da mais antiga para a mais recente. */
export const reunioes = regs => [...new Set(regs.map(r => r.semana).filter(Boolean))].sort();

/** Cartões de números, com a comparação com a semana anterior quando os dados permitem. */
export function numeros(dados) {
  const es = etapasDe(dados), regs = registrosDe(dados), abertas = es.filter(e => !fechada(e));
  const ativos = new Set(abertas.map(e => e.lista));
  const alemLB = abertas.filter(e => e.lb && e.pos && e.pos > e.lb).length;
  const alemLBAntes = abertas.filter(e => e.lb && e.pre && e.pre > e.lb).length;
  const mudaram = abertas.filter(e => e.pos && e.pre && e.pos !== e.pre);
  const rs = reunioes(regs), ult = rs.at(-1), pen = rs.at(-2);
  const nReu = d => regs.filter(r => r.semana === d).length;
  return {
    ativos: { v: ativos.size, de: new Set(es.map(e => e.lista)).size },
    andamento: { v: es.filter(e => e.stType === "custom").length },
    alemLB: { v: alemLB, antes: alemLBAntes },
    mudaram: { v: mudaram.length, adiadas: mudaram.filter(e => e.pos > e.pre).length, antecipadas: mudaram.filter(e => e.pos < e.pre).length },
    desvios: { v: ult ? nReu(ult) : 0, antes: pen ? nReu(pen) : null, reuniao: ult || null, anterior: pen || null },
    snap: dados.map(d => d.snap).filter(Boolean).sort()[0] || null,
  };
}

/** Análises rápidas: o que precisa de atenção, em grupos. Cada item aponta para a tarefa no app. */
export function atencao(dados, hoje) {
  const es = etapasDe(dados), regs = registrosDe(dados), snap = dados.map(d => d.snap).filter(Boolean).sort()[0] || "0000";
  const comRegistro = new Set(regs.filter(r => r.semana && r.semana >= snap).flatMap(r => r.t || []));
  const abertas = es.filter(e => !fechada(e));
  const item = (e, txt, extra = {}) => ({ tarefa: e.id, lista: e.lista, listaNome: e.listaNome, co: e.co, nome: e.name, txt, ...extra });
  const grupos = [
    { k: "fora", nome: "Etapas com datas fora das subtarefas", dica: "O término da Etapa não é o da última subtarefa.",
      itens: abertas.flatMap(e => {
        const fins = (e.subs || []).map(s => s.pos).filter(Boolean);
        if (!fins.length || !e.pos) return [];
        const max = fins.sort().at(-1);
        return max !== e.pos ? [item(e, `Etapa termina ${br(e.pos)}; última subtarefa ${br(max)} (${sinal(dif(e.pos, max))})`, { ord: -Math.abs(dif(e.pos, max)) })] : [];
      }) },
    { k: "vencidas", nome: "Etapas vencidas e não concluídas", dica: "Término antes de hoje e status ainda aberto.",
      itens: abertas.filter(e => e.pos && e.pos < hoje).map(e => item(e, `Venceu em ${br(e.pos)} (${dif(e.pos, hoje)} d) · ${e.status}`, { ord: e.pos })) },
    { k: "subs", nome: "Subtarefas vencidas", dica: "Subtarefas com término antes de hoje e não concluídas, por Etapa.",
      itens: abertas.flatMap(e => {
        const v = (e.subs || []).filter(s => s.pos && s.pos < hoje && !FECHADO.has(s.st));
        return v.length ? [item(e, `${v.length} subtarefa(s) vencida(s); a mais antiga em ${br(v.map(s => s.pos).sort()[0])}`, { ord: -v.length })] : [];
      }) },
    { k: "semlb", nome: "Etapas em andamento sem LB", dica: "A LB é definida quando a Etapa entra em progresso.",
      itens: abertas.filter(e => e.stType === "custom" && !e.lb).map(e => item(e, `Em andamento desde ${br(e.start)} sem LB`, { ord: e.start || "" })) },
    { k: "semdesvio", nome: "Etapa em andamento adiada sem desvio registrado", dica: `Término mudou desde a semana passada (${br(snap)}) e não há registro de desvio da Etapa.`,
      itens: abertas.filter(e => e.stType === "custom" && e.pos && e.pre && e.pos > e.pre && !comRegistro.has(e.id)).map(e => item(e, `${br(e.pre)} → ${br(e.pos)} (${sinal(dif(e.pre, e.pos))})`, { ord: -dif(e.pre, e.pos) })) },
  ];
  for (const g of grupos) g.itens.sort((a, b) => (a.ord < b.ord ? -1 : a.ord > b.ord ? 1 : 0));
  return grupos;
}

const ORIGENS = ["Interna", "Externa", "Sem classificação"];
const origemDe = r => (/^interna/i.test(r.origem || "") ? "Interna" : /^externa/i.test(r.origem || "") ? "Externa" : "Sem classificação");
/** Desvios das últimas `n` reuniões: por reunião (empilhado por origem), por causa e por setor. */
export function desvios(dados, n = 8) {
  const regs = registrosDe(dados), rs = reunioes(regs).slice(-n), noPeriodo = regs.filter(r => rs.includes(r.semana));
  const dias = r => (r.pre && r.pos ? Math.max(0, dif(r.pre, r.pos)) : 0);
  const porReuniao = rs.map(d => {
    const its = noPeriodo.filter(r => r.semana === d);
    return { reuniao: d, total: its.length, dias: its.reduce((s, r) => s + dias(r), 0), partes: ORIGENS.map(o => ({ origem: o, n: its.filter(r => origemDe(r) === o).length })) };
  });
  const ranking = campo => {
    const m = new Map();
    for (const r of noPeriodo) { const k = r[campo] || "Não informado"; const x = m.get(k) || { nome: k, n: 0, dias: 0 }; x.n++; x.dias += dias(r); m.set(k, x); }
    const todos = [...m.values()].sort((a, b) => b.n - a.n || b.dias - a.dias);
    if (todos.length <= 8) return todos;
    const resto = todos.slice(7);
    return [...todos.slice(0, 7), { nome: `Outras (${resto.length})`, n: resto.reduce((s, x) => s + x.n, 0), dias: resto.reduce((s, x) => s + x.dias, 0), outras: true }];
  };
  return { reunioes: rs, porReuniao, causas: ranking("causa"), setores: ranking("setor"), origens: ORIGENS, total: noPeriodo.length };
}

const br = d => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : "—");
const sinal = n => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n) + " d";

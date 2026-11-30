/* Feriados API (feriadosapi.com, Bini Labs): sugestões de feriados nacionais, do Paraná e de Curitiba.
   A chave (FERIADOS_API_KEY) fica só no Worker, como segredo. Nada é gravado sem confirmação na área da GPI:
   a busca devolve uma prévia comparada com o calendário já cadastrado. */

export const IBGE_CURITIBA = "4106902";
const BASE = "https://feriadosapi.com/api/v1/feriados";

/** "dd/mm/aaaa" ou "aaaa-mm-dd" -> "aaaa-mm-dd" */
export function paraDia(s) {
  const t = String(s || "").trim();
  let m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Busca os feriados de um ano (com os facultativos marcados), paginando. */
export async function buscarFeriados(ano, chave, { ibge = IBGE_CURITIBA, fetchFn = fetch } = {}) {
  if (!chave) throw new Error("FERIADOS_API_KEY não configurada no Worker");
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const url = `${BASE}?ano=${ano}&ibge=${ibge}&facultativos=true&limit=100&page=${page}`;
    const r = await fetchFn(url, { headers: { Authorization: `Bearer ${chave}` } });
    if (!r.ok) throw new Error(`Feriados API respondeu ${r.status}`);
    const d = await r.json();
    const lista = d.feriados || [];
    for (const f of lista) {
      const ini = paraDia(f.data);
      if (!ini) continue;
      const tipo = String(f.tipo || "").toUpperCase();
      const facultativo = f.facultativo === true || /FACULTATIV/.test(tipo) || /facultativ/i.test(f.nome || "");
      out.push({ ini, nome: String(f.nome || "Feriado").trim(), tipo, facultativo, ref: f.id ? String(f.id) : null });
    }
    const total = d.meta?.total ?? d.meta?.totalItems;
    if (lista.length < 100 || (total != null && out.length >= total)) break;
  }
  return out;
}

/** Compara a sugestão com o calendário cadastrado: novo, igual ou nome diferente. Facultativos vêm desmarcados. */
export function compararComCadastro(sugeridos, cadastrados) {
  const porDia = new Map();
  for (const c of cadastrados) {
    const fim = c.fim || c.ini;
    for (let d = c.ini; d <= fim; d = new Date(Date.parse(d + "T12:00:00Z") + 864e5).toISOString().slice(0, 10)) porDia.set(d, c);
  }
  return sugeridos.map(s => {
    const c = porDia.get(s.ini);
    const situacao = !c ? "novo" : c.nome.trim().toLowerCase() === s.nome.toLowerCase() ? "cadastrado" : "cadastrado com outro nome";
    return { ...s, abrangencia: "ambas", situacao, cadastrado: c ? { id: c.id, nome: c.nome } : null, marcado: situacao === "novo" && !s.facultativo };
  });
}

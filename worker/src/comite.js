/* Levantamento mensal do Comitê de Gestão de Projetos.
   - o preenchimento de cada mês fica no D1 (tabela comite), no lugar dos arquivos .json do app antigo;
   - os dados que já existem nos cronogramas (marcos, ficha, viabilidades, início e término de obra) vêm do
     dados.json do Painel, publicado pela rotina diária; a analista só confere (✓) ou corrige;
   - a base de comparação das datas marco é o comitê anterior salvo aqui ou, no primeiro mês, o retrato diário dos
     marcos (historico/marcos-AAAA-MM-DD.json) mais próximo da data escolhida, ou o arquivo antigo importado. */

const agora = () => new Date().toISOString();
export const EMPRESAS = { makeit: "Make It", gadens: "Gadens" };
export const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
export const MAX_BYTES = 900_000;

/** Os 13 marcos do comitê e o "🗓️ Código tarefa" de cada um nos cronogramas. */
export const MARCOS_COD = {
  ARR: "nov001", DUE: "inc001", ESC: "nov002", P01: "arq004", ALV: "leg009", RI: "leg010", LAN: "inc002",
  PEX: "arq006", PJ: "cef003", OBR: "eng001", TER: "eng002", CVCO: "leg011", ENT: "mar001",
};
/* fase do Painel -> situação do comitê */
const SITUACAO = { DUE: "Due diligence", EP: "Desenvolvimento (pré-lançamento)", AP: "Desenvolvimento (pré-lançamento)", ALV: "Desenvolvimento (pré-lançamento)", LAN: "Desenvolvimento (pré-lançamento)", LIB: "Lançado (pré-obra)", OBR: "Em obra", ENT: "Entregue" };
const ORDEM_V = ["V0", "V1", "V2", "V3", "V4"];
const r2 = v => (v == null || isNaN(+v) ? null : Math.round(+v * 100) / 100);

function bairroDe(end, cidade) {
  const p = String(end || "").split(",").map(s => s.trim()).filter(Boolean);
  const i = p.findIndex(s => /\s-\s?[A-Z]{2}$/.test(s) || (cidade && s.toLowerCase().startsWith(cidade.toLowerCase())));
  let b = i > 0 ? p[i - 1] : null;
  if (b && b.includes(" - ")) b = b.split(" - ").pop().trim(); // "688 - Novo Mundo"
  return b && !/^\d/.test(b) && !/^(rua|av|avenida|r\.|al\.|alameda|rodovia|estrada)\b/i.test(b) ? b : null;
}

/** Dados automáticos de uma empresa, a partir do dados.json do Painel (um item por empreendimento com cronograma). */
export function autoDoPainel(dados, empresa, cads = []) {
  const cad = new Map(cads.map(c => [String(c.lista), c]));
  const daEmpresa = e => (/gadens/i.test(e.incorporadora || "") ? "gadens" : "makeit") === empresa;
  /* inclui os empreendimentos sem cronograma no ClickUp (ex.: obras da Gadens): ficha e viabilidades valem mesmo assim */
  return (dados?.empreendimentos || []).filter(e => (e.lista_id || e.sigla) && daEmpresa(e)).map(e => {
    const c = cad.get(String(e.lista_id)) || {};
    const viabs = (e.viabilidades || []).filter(v => v.versao && v.situacao !== "Simulação");
    const vig = viabs.find(v => v.situacao === "Vigente") || viabs.slice().sort((a, b) => ORDEM_V.indexOf(b.versao) - ORDEM_V.indexOf(a.versao) || String(b.mes).localeCompare(String(a.mes)))[0];
    const marcos = {};
    for (const [k, cod] of Object.entries(MARCOS_COD)) { const m = e.marcos?.[cod]; if (m?.data) marcos[k] = { data: m.data, real: !!m.ok }; }
    const cidade = c.cidade || e.cidade || "";
    return {
      sigla: e.sigla || "", lista: e.lista_id ? String(e.lista_id) : "", nome: e.nome || "", codinome: e.ex_nome || "",
      cidade, bairro: c.bairro || e.bairro || bairroDe(e.endereco, cidade) || "",
      situacao: SITUACAO[e.fase] || "", fase: e.fase || null, legado: !!e.legado,
      uh: c.uh ?? (vig?.unidades ? Math.round(vig.unidades) : null),
      vgv: vig?.vgv_bruto ? r2(vig.vgv_bruto / 1e6) : null,
      marcos,
      obra: { inicio: marcos.OBR?.data?.slice(0, 7) || "", termino: marcos.TER?.data || "" },
      viabs: viabs.map(v => ({ fase: v.versao, data: v.mes || "", uh: v.unidades ? Math.round(v.unidades) : null, custo: r2(v.custo_m2), preco: r2(v.preco_medio), margem: v.margem == null ? null : r2(v.margem * 100), pendente: false, vigente: v.situacao === "Vigente" }))
        .sort((a, b) => ORDEM_V.indexOf(a.fase) - ORDEM_V.indexOf(b.fase) || String(a.data).localeCompare(String(b.data))),
    };
  });
}

/** Registros de desvio do mês (para o gráfico de motivos de atraso), a partir do registro/dados-<empresa>.json. */
export function desviosDoMes(reg, mes) {
  return (reg?.registros || []).filter(r => String(r.semana || "").startsWith(mes)).map(r => ({
    semana: r.semana, emp: r.emp || "", tipo: r.tipo || "", causa: r.causa || "Não informado", setor: r.setor || "Não informado", origem: r.origem || "",
    dias: r.pre && r.pos ? Math.round((Date.parse(r.pos) - Date.parse(r.pre)) / 864e5) : null,
  }));
}

/** Retrato dos marcos (siglas × 13 marcos) a partir de um historico/marcos-AAAA-MM-DD.json. */
export function marcosDoRetrato(ret) {
  const out = {};
  for (const [k, cod] of Object.entries(MARCOS_COD)) for (const [sig, v] of Object.entries(ret?.M?.[cod] || {})) {
    if (!v?.[0]) continue; (out[sig] ||= {})[k] = v[0];
  }
  return out;
}
/** Dia do retrato a usar: o mais recente até `dia`; se nenhum, o mais antigo. */
export function escolherRetrato(dias, dia) {
  const ds = [...dias].sort();
  return ds.filter(d => d <= dia).at(-1) || ds[0] || null;
}

/* ---------- D1 ---------- */
export async function listar(db, empresa) {
  const { results } = await db.prepare("SELECT mes, versao, atualizado_por, atualizado_em FROM comite WHERE empresa = ? ORDER BY mes DESC").bind(empresa).all();
  return results;
}
export async function ler(db, empresa, mes) {
  const r = await db.prepare("SELECT * FROM comite WHERE empresa = ? AND mes = ?").bind(empresa, mes).first();
  return r ? { mes: r.mes, versao: r.versao, por: r.atualizado_por, em: r.atualizado_em, estado: JSON.parse(r.dados) } : null;
}
/** O comitê salvo mais recente antes de `mes` (base de comparação e ponto de partida do mês). */
export async function anterior(db, empresa, mes) {
  const r = await db.prepare("SELECT mes FROM comite WHERE empresa = ? AND mes < ? ORDER BY mes DESC LIMIT 1").bind(empresa, mes).first();
  return r ? ler(db, empresa, r.mes) : null;
}
/** Grava o estado. `versao` é a que o navegador leu (0 = ainda não existia); se outra aba gravou antes, devolve conflito. */
export async function gravar(db, empresa, mes, estado, versao, email) {
  const txt = JSON.stringify(estado);
  if (txt.length > MAX_BYTES) return { erro: "preenchimento grande demais para salvar", status: 413 };
  const em = agora();
  if (!versao) {
    const r = await db.prepare("INSERT INTO comite (empresa, mes, dados, versao, atualizado_por, atualizado_em) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(empresa, mes) DO NOTHING")
      .bind(empresa, mes, txt, email, em).run();
    if (!r.meta?.changes) return { erro: "outra pessoa começou este mês antes; recarregue a página", status: 409 };
    return { versao: 1, em, por: email };
  }
  const r = await db.prepare("UPDATE comite SET dados = ?, versao = versao + 1, atualizado_por = ?, atualizado_em = ? WHERE empresa = ? AND mes = ? AND versao = ?")
    .bind(txt, email, em, empresa, mes, versao).run();
  if (!r.meta?.changes) {
    const atual = await db.prepare("SELECT atualizado_por, atualizado_em FROM comite WHERE empresa = ? AND mes = ?").bind(empresa, mes).first();
    return { erro: atual ? `${atual.atualizado_por} salvou este levantamento em outra janela; recarregue para continuar` : "levantamento não encontrado", status: 409 };
  }
  return { versao: versao + 1, em, por: email };
}
export async function excluir(db, empresa, mes) {
  await db.prepare("DELETE FROM comite WHERE empresa = ? AND mes = ?").bind(empresa, mes).run();
}

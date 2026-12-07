/* Configurações: usuários e administradores, cadastro complementar dos empreendimentos, links úteis, dias não úteis,
   rotinas e snapshots, histórico de versões e o registro das alterações de configuração. Só administradores alteram;
   os demais veem tudo. */
import { S, api, toast, folha, fecharFolha, nomeDe } from "./aplicativo.js";
import { esc, avatar, br } from "./campos.js";
import { CONFIG, LOGO, recarregarFeriados } from "./estrutura.js";
import { lerLinks } from "./home.js";

const $ = s => document.querySelector(s);
const ABR = { ambas: "Make It e Gadens", makeit: "Make It", gadens: "Gadens" };
const quando = iso => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const ICO = {
  lapis: `<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>`,
  lixo: `<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>`,
  cima: `<svg viewBox="0 0 24 24"><path d="M6 14l6-6 6 6"/></svg>`,
  baixo: `<svg viewBox="0 0 24 24"><path d="M6 10l6 6 6-6"/></svg>`,
};
const ib = (acao, id, ico, rot, extra = "") => `<button class="ib" data-${acao}="${esc(id)}" aria-label="${esc(rot)}" data-tip="${esc(rot)}" ${extra}>${ICO[ico]}</button>`;
const somenteLeitura = () => (S.eu.admin ? "" : `<p class="msg cfg-ro">Só administradores alteram esta seção. Você está vendo em modo de leitura.</p>`);
const confirmar = (titulo, texto, ok = "Excluir") => new Promise(res => folha(`<h2>${esc(titulo)}</h2><p class="muted" style="margin:0">${texto}</p><div class="acts"><button class="btn" id="cfN">Cancelar</button><button class="btn primary perigo" id="cfS">${esc(ok)}</button></div>`, f => {
  f.querySelector("#cfN").onclick = () => { fecharFolha(); res(false); };
  f.querySelector("#cfS").onclick = () => { fecharFolha(); res(true); };
}));

export async function paginaConfig(sub) {
  const c = CONFIG.find(x => x.id === sub) || CONFIG[0];
  $("#topo").innerHTML = `<div class="tb-2 pg"><h1>Configurações</h1><span class="emp-meta">${esc(c.nome)}</span>${S.eu.admin ? `<span class="sp"></span><span class="pill adm">Administrador</span>` : ""}</div>`;
  const el = $("#conteudo");
  el.innerHTML = `<div class="pag"><nav class="seg-cfg">${CONFIG.map(x => `<a href="#/config/${x.id}" aria-current="${x.id === c.id}">${esc(x.nome)}</a>`).join("")}</nav><div id="cfgCorpo" class="cfg"><p class="empty">Carregando…</p></div></div>`;
  const corpo = el.querySelector("#cfgCorpo");
  try { await (SECOES[c.id] || SECOES.usuarios)(corpo); }
  catch (e) { corpo.innerHTML = `<p class="msg err">Não foi possível carregar: ${esc(e.message)}</p>`; }
}
const repintar = () => paginaConfig(location.hash.split("/")[2]);

const SECOES = {
  /* ---------- usuários ---------- */
  async usuarios(corpo) {
    S.usuarios = await api("/usuarios");
    corpo.innerHTML = `<p class="cap">Pessoas que já entraram no aplicativo pelo Cloudflare Access. Administradores alteram links, dias não úteis e o cadastro dos empreendimentos${S.eu.admin ? " e podem dar ou tirar esse papel" : ""}.</p>
      <div class="tabela-s"><table class="fl"><thead><tr><th>Nome</th><th>Cargo ou área</th><th>E-mail</th><th>Desde</th><th>Papel</th></tr></thead><tbody>${S.usuarios.map(u => `<tr>
        <td><span class="cfg-p">${avatar(u)}${esc(u.nome)}</span></td><td>${esc(u.cargo || "—")}</td><td class="muted">${esc(u.email)}</td>
        <td class="muted">${u.criado_em ? br(u.criado_em.slice(0, 10)) : "—"}</td>
        <td>${S.eu.admin && !u.fixo ? `<label class="cfg-sw"><input type="checkbox" data-adm="${esc(u.email)}" ${u.admin ? "checked" : ""}> Administrador</label>` : u.admin ? `<span class="pill adm" ${u.fixo ? 'data-tip="Administrador fixo, definido na Cloudflare (segredo ADMINS)"' : ""}>Administrador${u.fixo ? " · fixo" : ""}</span>` : `<span class="muted">Leitura e edição dos cronogramas</span>`}</td></tr>`).join("")}</tbody></table></div>`;
    corpo.querySelectorAll("[data-adm]").forEach(cb => cb.onchange = async () => {
      try { await api(`/usuarios/${encodeURIComponent(cb.dataset.adm)}/admin`, { method: "PUT", body: JSON.stringify({ admin: cb.checked }) }); toast(cb.checked ? `${nomeDe(cb.dataset.adm)} agora é administrador.` : `${nomeDe(cb.dataset.adm)} deixou de ser administrador.`); }
      catch (e) { cb.checked = !cb.checked; toast(e.message); }
    });
  },

  /* ---------- empreendimentos ---------- */
  async empreendimentos(corpo) {
    S.emp = await api("/empreendimentos");
    const val = (e, k) => {
      const v = e[k], doApp = e.cadastro?.campos.includes(k);
      const t = v == null || v === "" ? `<span class="muted">—</span>` : esc(String(v));
      return doApp ? `<span class="cfg-app" data-tip="${esc(`Cadastrado no app${e.cadastro.painel[k] != null ? `; no Painel: ${e.cadastro.painel[k]}` : "; vazio no Painel"}`)}">${t}</span>` : t;
    };
    corpo.innerHTML = `${somenteLeitura()}<p class="cap">Os dados vêm do Painel de Controle (cidade, linha e unidades da viabilidade vigente; o bairro vem do endereço). O que é cadastrado aqui vale por cima do Painel e aparece <span class="cfg-app">destacado</span>. Cronogramas que ainda não estão no Painel aparecem com a origem "só ClickUp".</p>
      <div class="tabela-s"><table class="fl"><thead><tr><th>Empreendimento</th><th>Incorporadora</th><th>Fase</th><th>Cidade</th><th>Bairro</th><th>Linha</th><th>UH</th><th>Origem</th>${S.eu.admin ? "<th></th>" : ""}</tr></thead><tbody>
      ${S.emp.slice().sort((a, b) => a.nome.localeCompare(b.nome, "pt")).map(e => `<tr><td><a href="#/l/${e.lista}"><img class="cfg-logo" src="${LOGO[e.empresa]}" alt="">${esc(e.nome)}</a></td><td>${e.empresa === "gadens" ? "Gadens" : "Make It"}</td><td>${esc(e.faseNome || "—")}</td>
        <td>${val(e, "cidade")}</td><td>${val(e, "bairro")}</td><td>${val(e, "linha")}</td><td>${val(e, "uh")}</td><td class="muted">${e.origem === "estrutura" ? "só ClickUp" : "Painel"}${e.cadastro ? " + app" : ""}</td>
        ${S.eu.admin ? `<td>${ib("emp", e.lista, "lapis", "Editar " + e.nome)}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
    corpo.querySelectorAll("[data-emp]").forEach(b => b.onclick = () => editarEmp(S.emp.find(e => e.lista === b.dataset.emp)));
  },

  /* ---------- links úteis ---------- */
  async links(corpo) {
    const ls = await lerLinks(true);
    corpo.innerHTML = `${somenteLeitura()}<div class="sec-h"><p class="cap">Aparecem na página inicial e na barra lateral, nesta ordem.</p>${S.eu.admin ? `<button class="btn primary" id="lkNovo">Novo link</button>` : ""}</div>
      <div class="tabela-s"><table class="fl"><thead><tr><th>Link</th><th>Endereço</th><th>Empresa</th>${S.eu.admin ? "<th></th>" : ""}</tr></thead><tbody>
      ${ls.map((l, i) => `<tr><td><span class="cfg-p"><span class="li-s${l.empresa ? " " + l.empresa : ""}">${esc(l.sigla || "")}</span><span><b>${esc(l.nome)}</b><br><small class="muted">${esc(l.descricao || "")}</small></span></span></td>
        <td><a href="${esc(l.url)}" target="_blank" rel="noopener" class="cfg-url">${esc(l.url.replace(/^https:\/\//, "").slice(0, 40))}${l.url.length > 48 ? "…" : ""}</a></td><td>${l.empresa ? ABR[l.empresa] : '<span class="muted">—</span>'}</td>
        ${S.eu.admin ? `<td><span class="cfg-acts">${ib("sobe", l.id, "cima", "Subir", i ? "" : "disabled")}${ib("desce", l.id, "baixo", "Descer", i < ls.length - 1 ? "" : "disabled")}${ib("lk", l.id, "lapis", "Editar " + l.nome)}${ib("lkdel", l.id, "lixo", "Excluir " + l.nome)}</span></td>` : ""}</tr>`).join("") || `<tr><td colspan="4" class="muted">Nenhum link cadastrado.</td></tr>`}</tbody></table></div>`;
    if (!S.eu.admin) return;
    corpo.querySelector("#lkNovo").onclick = () => editarLink(null);
    corpo.querySelectorAll("[data-lk]").forEach(b => b.onclick = () => editarLink(ls.find(l => l.id === +b.dataset.lk)));
    corpo.querySelectorAll("[data-lkdel]").forEach(b => b.onclick = async () => {
      const l = ls.find(x => x.id === +b.dataset.lkdel);
      if (!(await confirmar("Excluir link", `Excluir <b>${esc(l.nome)}</b>? Fica registrado no histórico de configurações.`))) return;
      try { await api("/links/" + l.id, { method: "DELETE" }); toast("Link excluído."); repintar(); } catch (e) { toast(e.message); }
    });
    const mover = async (id, d) => {
      const ids = ls.map(l => l.id), i = ids.indexOf(id), j = i + d; if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      try { await api("/links/ordem", { method: "PUT", body: JSON.stringify({ ids }) }); repintar(); } catch (e) { toast(e.message); }
    };
    corpo.querySelectorAll("[data-sobe]").forEach(b => b.onclick = () => mover(+b.dataset.sobe, -1));
    corpo.querySelectorAll("[data-desce]").forEach(b => b.onclick = () => mover(+b.dataset.desce, 1));
  },

  /* ---------- dias não úteis ---------- */
  async dias(corpo) {
    const [fs, log] = await Promise.all([api("/feriados", {}, "/api"), api("/feriados/log", {}, "/api").catch(() => [])]);
    const anoAt = new Date().getFullYear();
    corpo.innerHTML = `${somenteLeitura()}<p class="cap">Feriados e dias não úteis usados pelo motor do cronograma nas defasagens e durações em dias úteis ("du"). Sábados e domingos já contam como não úteis.</p>
      ${S.eu.admin ? `<div class="sec-h"><span class="cfg-anos"><span class="cap">Importar da Feriados API (Curitiba):</span>${[anoAt, anoAt + 1, anoAt + 2].map(a => `<button class="btn mini" data-ano="${a}">${a}</button>`).join("")}</span><button class="btn primary" id="diaNovo">Novo dia não útil</button></div>` : ""}
      <div class="tabela-s"><table class="fl"><thead><tr><th>Data</th><th>Nome</th><th>Vale para</th><th>Origem</th><th>Cadastrado por</th>${S.eu.admin ? "<th></th>" : ""}</tr></thead><tbody>
      ${fs.map(f => `<tr><td>${br(f.ini)}${f.fim && f.fim !== f.ini ? " a " + br(f.fim) : ""}</td><td>${esc(f.nome)}</td><td>${ABR[f.abrangencia] || esc(f.abrangencia || "")}</td><td class="muted">${f.origem === "feriadosapi" ? "Feriados API" : "manual"}</td><td class="muted">${esc(f.criado_por ? nomeDe(f.criado_por) : "—")}</td>
        ${S.eu.admin ? `<td><span class="cfg-acts">${ib("dia", f.id, "lapis", "Editar " + f.nome)}${ib("diadel", f.id, "lixo", "Excluir " + f.nome)}</span></td>` : ""}</tr>`).join("") || `<tr><td colspan="6" class="muted">Nenhum dia cadastrado.</td></tr>`}</tbody></table></div>
      <section><h3 class="pg-t">Registro de alterações dos dias não úteis</h3>${tabelaLog(log.map(r => ({ em: r.quando, email: r.quem, acao: r.acao, x: JSON.parse(r.depois || r.antes || "{}"), antes: JSON.parse(r.antes || "null") })).map(r => ({
        em: r.em, email: r.email, txt: `${{ criar: "Incluiu", alterar: "Alterou", excluir: "Excluiu" }[r.acao] || r.acao} ${esc(r.x.nome || "")} (${br(r.x.ini)}${r.x.fim ? " a " + br(r.x.fim) : ""})${r.acao === "alterar" && r.antes ? `<span class="muted"> · antes: ${esc(r.antes.nome)} (${br(r.antes.ini)}${r.antes.fim ? " a " + br(r.antes.fim) : ""})</span>` : ""}` })))}</section>`;
    if (!S.eu.admin) return;
    corpo.querySelector("#diaNovo").onclick = () => editarDia(null);
    corpo.querySelectorAll("[data-dia]").forEach(b => b.onclick = () => editarDia(fs.find(f => f.id === +b.dataset.dia)));
    corpo.querySelectorAll("[data-diadel]").forEach(b => b.onclick = async () => {
      const f = fs.find(x => x.id === +b.dataset.diadel);
      if (!(await confirmar("Excluir dia não útil", `Excluir <b>${esc(f.nome)}</b> (${br(f.ini)})? O motor volta a contar esse dia como útil. Fica registrado no log.`))) return;
      try { await api("/feriados/" + f.id, { method: "DELETE" }, "/api"); toast("Excluído."); await recarregarFeriados(); repintar(); } catch (e) { toast(e.message); }
    });
    corpo.querySelectorAll("[data-ano]").forEach(b => b.onclick = () => importar(+b.dataset.ano));
  },

  /* ---------- rotinas e snapshots ---------- */
  async rotinas(corpo) {
    const r = await api("/rotinas");
    const ret = (r.retratos.itens || []).slice().sort((a, b) => (a.dia < b.dia ? 1 : -1));
    const porTipo = t => ret.filter(x => x.tipo === t);
    const resumo = x => { try { const j = JSON.parse(x.resumo || "null"); return j ? Object.entries(j).filter(([, v]) => typeof v !== "object").map(([k, v]) => `${k}: ${v}`).join(" · ") : ""; } catch { return ""; } };
    corpo.innerHTML = `<div class="cfg-rot">
      <article class="hcard"><h3>Rotina diária (GitHub, 06h17)</h3><p>Lê os cronogramas do ClickUp, guarda o retrato do dia e gera os dados do Registro de Desvios e da página inicial. Roda de novo na segunda às 23h07, depois da atualização dos cronogramas.</p></article>
      <article class="hcard"><h3>Data Semana Passada (GitHub, domingo 18h17)</h3><p>Grava no campo "Data Semana Passada" o término atual de cada tarefa. É a referência da reunião de terça para os registros de desvio.</p></article>
      <article class="hcard"><h3>Worker (Cloudflare)</h3><p>De hora em hora relê os cronogramas para a análise de vínculos; a cada 5 minutos envia ao ClickUp a fila do Registro de Desvios. As execuções estão abaixo.</p></article>
      <article class="hcard"><h3>Snapshots</h3><p>Retratos guardados no repositório (pasta <code>historico</code>): <b>${porTipo("etapas").length}</b> retratos diários das Etapas${ret.length ? `, de ${br(ret.at(-1).dia)} a ${br(ret[0].dia)}` : ""}. São eles que mostram nas notificações quais términos mudaram.</p></article>
      <article class="hcard"><h3>Relatório semanal de IA</h3><p>Segunda às 7h, depois de agendado com o Eduardo, escreve no Doc "Relatórios semanais da GPI (IA)". O app só lê esse Doc.</p></article></div>
      <section><h3 class="pg-t">Últimas execuções do Worker</h3><div class="tabela-s"><table class="fl"><thead><tr><th>Início</th><th>Origem</th><th>Quem</th><th>Status</th><th class="num">Chamadas</th><th>Resumo</th></tr></thead><tbody>
        ${r.execucoes.map(x => `<tr><td>${quando(x.inicio)}</td><td>${x.origem === "cron" ? "automática" : "manual"}</td><td class="muted">${esc(x.quem ? nomeDe(x.quem) : "—")}</td><td><span class="st-${esc(x.status)}">${{ ok: "concluída", erro: "erro", rodando: "rodando" }[x.status] || esc(x.status)}</span></td><td class="num">${x.chamadas ?? "—"}</td><td class="muted cfg-res">${esc(x.erro || resumo(x))}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">Nenhuma execução registrada.</td></tr>`}</tbody></table></div></section>
      <section><h3 class="pg-t">Retratos guardados</h3>${r.retratos.erro ? `<p class="msg err">Não foi possível listar: ${esc(r.retratos.erro)}</p>` : `<div class="cfg-ret">${ret.slice(0, 60).map(x => `<span class="pill" data-tip="${esc(`${x.tipo} · ${(x.tamanho / 1024).toFixed(0)} kB`)}">${br(x.dia)}${x.tipo !== "etapas" ? ` · ${esc(x.tipo)}` : ""}</span>`).join("")}${ret.length > 60 ? `<span class="cap">e mais ${ret.length - 60}</span>` : ""}</div>`}</section>`;
  },

  /* ---------- versões ---------- */
  async versoes(corpo) {
    const vs = await fetch("/versoes.json", { cache: "no-store" }).then(r => r.json());
    corpo.innerHTML = `<ol class="cfg-ver">${vs.map(v => `<li><div class="cfg-vh"><span class="pill">${esc(v.versao)}</span><b>${esc(v.titulo)}</b><span class="cap">${br(v.data)}</span></div><ul>${v.itens.map(i => `<li>${esc(i)}</li>`).join("")}</ul></li>`).join("")}</ol>`;
  },

  /* ---------- registro de alterações ---------- */
  async historico(corpo) {
    const h = await api("/config/historico");
    const desc = r => {
      const d = r.depois || {}, a = r.antes || {};
      if (r.tipo === "admin") return `${d.admin ? "Deu" : "Tirou"} o papel de administrador ${d.admin ? "a" : "de"} <b>${esc(nomeDe(r.ref))}</b>`;
      if (r.tipo === "link") return r.depois == null ? `Excluiu o link <b>${esc(a.nome || "")}</b>` : r.antes == null ? `Criou o link <b>${esc(d.nome || "")}</b>` : `Alterou o link <b>${esc(d.nome || a.nome || "")}</b>`;
      if (r.tipo === "links-ordem") return "Mudou a ordem dos links";
      if (r.tipo === "cadastro") { const e = S.emp.find(x => x.lista === r.ref); return `Alterou o cadastro de <b>${esc(e?.nome || r.ref)}</b>: ${esc(["bairro", "cidade", "linha", "uh"].filter(k => (a[k] ?? null) !== (d[k] ?? null)).map(k => `${k === "uh" ? "UH" : k} ${a[k] ?? "—"} → ${d[k] ?? "—"}`).join(", ") || "sem mudança")}`; }
      return esc(r.tipo);
    };
    corpo.innerHTML = `<p class="cap">Tudo o que foi alterado nas Configurações (as alterações dos dias não úteis ficam na seção deles).</p>${tabelaLog(h.map(r => ({ em: r.em, email: r.email, txt: desc(r) })))}`;
  },
};

function tabelaLog(rs) {
  if (!rs.length) return `<p class="cap">Nada registrado ainda.</p>`;
  return `<div class="tabela-s"><table class="fl"><thead><tr><th>Quando</th><th>Quem</th><th>O quê</th></tr></thead><tbody>${rs.map(r => `<tr><td class="muted">${quando(r.em)}</td><td>${esc(nomeDe(r.email))}</td><td class="cfg-txt">${r.txt}</td></tr>`).join("")}</tbody></table></div>`;
}

/* ---------- formulários ---------- */
function editarEmp(e) {
  const v = k => esc(e.cadastro?.campos.includes(k) ? e[k] ?? "" : "");
  const ph = k => esc(String((e.cadastro?.campos.includes(k) ? e.cadastro.painel[k] : e[k]) ?? ""));
  folha(`<h2>${esc(e.nome)}</h2><p class="muted" style="margin:0">Preencha só o que estiver faltando ou errado no Painel. Em branco, vale o que vem do Painel (em cinza).</p>
    <label>Bairro<input id="ceBairro" maxlength="60" value="${v("bairro")}" placeholder="${ph("bairro")}"></label>
    <label>Cidade<input id="ceCidade" maxlength="60" value="${v("cidade")}" placeholder="${ph("cidade")}"></label>
    <label>Linha<input id="ceLinha" maxlength="40" value="${v("linha")}" placeholder="${ph("linha")}"></label>
    <label>Unidades (UH)<input id="ceUh" type="number" min="0" max="5000" value="${v("uh")}" placeholder="${ph("uh")}"></label>
    ${e.cadastro ? `<p class="cap" style="margin:0">Última alteração: ${esc(nomeDe(e.cadastro.por))}, ${quando(e.cadastro.em)}</p>` : ""}
    <div class="acts"><button class="btn" id="ceN">Cancelar</button><button class="btn primary" id="ceS">Salvar</button></div>`, f => {
    f.querySelector("#ceN").onclick = fecharFolha;
    f.querySelector("#ceS").onclick = async () => {
      const g = id => f.querySelector(id).value.trim();
      try { await api("/cadastros/" + e.lista, { method: "PUT", body: JSON.stringify({ bairro: g("#ceBairro"), cidade: g("#ceCidade"), linha: g("#ceLinha"), uh: g("#ceUh") === "" ? null : +g("#ceUh") }) }); fecharFolha(); toast("Cadastro salvo."); repintar(); }
      catch (err) { toast(err.message); }
    };
  });
}
function editarLink(l) {
  folha(`<h2>${l ? "Editar link" : "Novo link"}</h2>
    <label>Nome<input id="lkNome" maxlength="60" value="${esc(l?.nome || "")}" placeholder="Ex.: BI Explorer"></label>
    <label>Endereço (https)<input id="lkUrl" type="url" value="${esc(l?.url || "")}" placeholder="https://"></label>
    <label>Descrição curta<input id="lkDesc" maxlength="80" value="${esc(l?.descricao || "")}"></label>
    <div class="cfg-2"><label>Sigla<input id="lkSig" maxlength="3" value="${esc(l?.sigla || "")}" placeholder="auto"></label>
    <label>Empresa<select id="lkCo"><option value="">Nenhuma</option><option value="makeit" ${l?.empresa === "makeit" ? "selected" : ""}>Make It</option><option value="gadens" ${l?.empresa === "gadens" ? "selected" : ""}>Gadens</option></select></label></div>
    <div class="acts"><button class="btn" id="lkN">Cancelar</button><button class="btn primary" id="lkS">Salvar</button></div>`, f => {
    f.querySelector("#lkN").onclick = fecharFolha;
    f.querySelector("#lkS").onclick = async () => {
      const b = { nome: f.querySelector("#lkNome").value, url: f.querySelector("#lkUrl").value, descricao: f.querySelector("#lkDesc").value, sigla: f.querySelector("#lkSig").value, empresa: f.querySelector("#lkCo").value || null };
      try { await api(l ? "/links/" + l.id : "/links", { method: l ? "PUT" : "POST", body: JSON.stringify(b) }); fecharFolha(); toast("Link salvo."); repintar(); }
      catch (e) { toast(e.message); }
    };
  });
}
function editarDia(d) {
  folha(`<h2>${d ? "Editar dia não útil" : "Novo dia não útil"}</h2>
    <div class="cfg-2"><label>Data inicial<input id="dIni" type="date" value="${esc(d?.ini || "")}" required></label><label>Data final (opcional)<input id="dFim" type="date" value="${esc(d?.fim || "")}"></label></div>
    <label>Nome<input id="dNome" maxlength="120" value="${esc(d?.nome || "")}" placeholder="Ex.: Férias coletivas"></label>
    <label>Vale para<select id="dAbr">${Object.entries(ABR).map(([k, n]) => `<option value="${k}" ${d?.abrangencia === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <div class="acts"><button class="btn" id="dN">Cancelar</button><button class="btn primary" id="dS">Salvar</button></div>`, f => {
    f.querySelector("#dN").onclick = fecharFolha;
    f.querySelector("#dS").onclick = async () => {
      const b = { ini: f.querySelector("#dIni").value, fim: f.querySelector("#dFim").value || null, nome: f.querySelector("#dNome").value, abrangencia: f.querySelector("#dAbr").value };
      try { await api(d ? "/feriados/" + d.id : "/feriados", { method: d ? "PUT" : "POST", body: JSON.stringify(b) }, "/api"); fecharFolha(); toast("Salvo."); await recarregarFeriados(); repintar(); }
      catch (e) { toast(e.message); }
    };
  });
}
async function importar(ano) {
  let s;
  try { s = await api("/feriados/sugestao?ano=" + ano, {}, "/api"); } catch (e) { toast(e.message); return; }
  const SIT = { novo: "novo", cadastrado: "já cadastrado", "cadastrado com outro nome": "cadastrado com outro nome" };
  folha(`<h2>Feriados de ${ano} · Curitiba</h2><p class="muted" style="margin:0">Fonte: ${esc(s.fonte)}. Marque o que deve virar dia não útil. Pontos facultativos vêm desmarcados. Nada é gravado até você confirmar.</p>
    <div class="tabela-s cfg-imp"><table class="fl"><thead><tr><th></th><th>Data</th><th>Nome</th><th>Tipo</th><th>Situação</th></tr></thead><tbody>
    ${s.itens.map((x, i) => `<tr><td><input type="checkbox" data-i="${i}" ${x.marcado ? "checked" : ""} ${x.situacao === "cadastrado" ? "disabled" : ""} aria-label="Importar ${esc(x.nome)}"></td><td>${br(x.ini)}</td><td>${esc(x.nome)}</td><td>${esc(x.facultativo ? "Ponto facultativo" : String(x.tipo || "").toLowerCase())}</td><td class="sit-${x.situacao === "novo" ? "n" : x.situacao === "cadastrado" ? "c" : "o"}">${SIT[x.situacao] || esc(x.situacao)}</td></tr>`).join("")}</tbody></table></div>
    <div class="acts"><span class="cap" id="impN" style="margin-right:auto"></span><button class="btn" id="impC">Cancelar</button><button class="btn primary" id="impOk">Gravar selecionados</button></div>`, f => {
    f.classList.add("larga");
    const conta = () => { f.querySelector("#impN").textContent = f.querySelectorAll("input[data-i]:checked").length + " selecionado(s)"; };
    f.querySelectorAll("input[data-i]").forEach(c => c.onchange = conta); conta();
    f.querySelector("#impC").onclick = fecharFolha;
    f.querySelector("#impOk").onclick = async () => {
      const itens = [...f.querySelectorAll("input[data-i]:checked")].map(c => s.itens[+c.dataset.i]).map(x => ({ ini: x.ini, nome: x.nome, abrangencia: x.abrangencia, ref: x.ref }));
      if (!itens.length) { toast("Nada selecionado."); return; }
      try { const r = await api("/feriados/importar", { method: "POST", body: JSON.stringify({ itens }) }, "/api"); toast(r.gravados + " gravado(s)."); fecharFolha(); await recarregarFeriados(); repintar(); }
      catch (e) { toast(e.message); }
    };
  });
}

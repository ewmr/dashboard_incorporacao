"""API do ClickUp simulada, só para desenvolvimento local do aplicativo (wrangler dev com CLICKUP_BASE).

Serve as rotas que o aplicativo usa (/folder/{id}/list, /list/{id}, /list/{id}/field, /list/{id}/task)
a partir de dev/semente-lista-teste.json (fora do git). Toda lista devolve as tarefas da lista de teste.
Gravações (PUT /task/{id} com datas, POST /task/{id}/field/{campo}) ficam só na memória deste processo.
Uso: python3 dev/api_simulada.py 8790
"""
import json, re, sys, pathlib, zlib, time
from http.server import BaseHTTPRequestHandler, HTTPServer

AQUI = pathlib.Path(__file__).parent
SEMENTE = json.loads((AQUI / "semente-lista-teste.json").read_text(encoding="utf-8"))

STATUSES = [
    {"status": "em aberto", "color": "#87909e", "orderindex": 0, "type": "open"},
    {"status": "em progresso", "color": "#4466ff", "orderindex": 1, "type": "custom"},
    {"status": "em progresso fora do prazo", "color": "#ff9527", "orderindex": 2, "type": "custom"},
    {"status": "em atraso", "color": "#d33d44", "orderindex": 3, "type": "custom"},
    {"status": "cancelado", "color": "#d33d44", "orderindex": 4, "type": "done"},
    {"status": "concluído com atraso", "color": "#87d400", "orderindex": 5, "type": "done"},
    {"status": "concluído", "color": "#008844", "orderindex": 6, "type": "closed"},
]
COR_STATUS = {s["status"]: s["color"] for s in STATUSES}
SETOR = [("512de69a-365f-41ff-bb95-b29d3121dc11", "Incorporação", "#8d64d4"), ("59d38164-1ca2-46d1-9a6b-6793313b9a06", "Engenharia", "#e25b31"),
         ("b3ee607b-39e4-43c2-9cf1-13ed811d0909", "Marketing", "#39b16a"), ("bd359df5-9122-4e2c-b971-23fd6be7f353", "Jurídico", "#a76060"),
         ("2e8d5910-61af-4352-9a26-cc33b97d4e9e", "Novos Negócios", "#f9d900"), ("90c3f5ea-56af-44c7-8b04-00e7264c98e0", "Legalização", "#d265e6"),
         ("68c5cadd-0a08-44ce-8f29-b51dab28228c", "Crédito Imobiliário", "#ab4aba"), ("2351d75d-bf33-43d8-9a8a-37aa920e8cbe", "Produto", "#0091ff")]
CAMPOS = [
    {"id": "3ae0bace-da1d-4444-a177-3646d8d52894", "name": "Dep. p/ Gantt", "type": "drop_down",
     "type_config": {"options": [{"id": i, "name": n, "color": c, "orderindex": k} for k, (i, n, c) in enumerate(SETOR)]}},
    {"id": "8930bf39-a9af-4c94-9a12-0e416f6f8a93", "name": "🔗 Predecessoras", "type": "short_text", "type_config": {}},
    {"id": "286f87fc-bd09-4c6b-a503-ed9334dc868b", "name": "🔗 Predecessoras (leitura)", "type": "short_text", "type_config": {}},
    {"id": "aa589ee0-8706-4d52-8146-f69dd117c65f", "name": "🗓️ LB data de término", "type": "date", "type_config": {}},
    {"id": "943f0c3a-a967-4bd5-8838-b9534e672bcc", "name": "Data Semana Passada", "type": "date", "type_config": {}},
    {"id": "76d8f7b4-c8c8-406c-94b0-0abd9933143f", "name": "🗓️ Marco", "type": "checkbox", "type_config": {}},
    {"id": "a0175d30-acb0-431e-a633-19a527dcf051", "name": "⏱️ Duração (GPI)", "type": "short_text", "type_config": {}},
    {"id": "42b257b5-ddac-48b6-a109-5b8e6d024f26", "name": "🗓️ ️ Duração", "type": "formula", "type_config": {}},
    {"id": "5c1f0e2a-7d1b-4c55-9a3e-1f2b3c4d5e01", "name": "Observação", "type": "text", "type_config": {}},
    {"id": "5c1f0e2a-7d1b-4c55-9a3e-1f2b3c4d5e02", "name": "Área (m²)", "type": "number", "type_config": {}},
    {"id": "5c1f0e2a-7d1b-4c55-9a3e-1f2b3c4d5e03", "name": "Protocolo em", "type": "date", "type_config": {}},
    {"id": "5c1f0e2a-7d1b-4c55-9a3e-1f2b3c4d5e04", "name": "Link do processo", "type": "url", "type_config": {}},
    {"id": "5c1f0e2a-7d1b-4c55-9a3e-1f2b3c4d5e05", "name": "Pendências", "type": "labels",
     "type_config": {"options": [{"id": "p-doc", "label": "documentação", "color": "#e5484d"}, {"id": "p-ass", "label": "assinatura", "color": "#0091ff"}, {"id": "p-pag", "label": "pagamento", "color": "#30a46c"}]}},
    {"id": "1a4d1964-1f3b-44c9-83ed-92a31741656e", "name": "🗓️ Código tarefa", "type": "labels",
     "type_config": {"options": [{"id": "4bb81bb6-53ea-48a0-9be7-92aec9c74643", "label": "leg001", "color": "#FF7FAB"},
                                 {"id": "10e0c8b1-d975-4353-af0a-cfe935608793", "label": "inc001", "color": "#7C4DFF"},
                                 {"id": "df3b541a-f633-426e-bb4d-a1d11bf5f840", "label": "nov001", "color": "#f9d900"}]}},
]
PESSOAS = [{"id": 1, "username": "Lidia Lhose", "initials": "LL", "color": "#7b68ee"}, {"id": 2, "username": "Isabela Raizel", "initials": "IR", "color": "#e5484d"},
           {"id": 3, "username": "Eduardo Rosa", "initials": "ER", "color": "#ff9100"}, {"id": 4, "username": "Nathalia Rodrigues", "initials": "NR", "color": "#30a46c"}]
TAGS = [{"name": "inc - " + n.lower(), "tag_bg": c, "tag_fg": "#ffffff"} for _, n, c in SETOR] + [{"name": "inc - geral", "tag_bg": "#7b68ee", "tag_fg": "#ffffff"}, {"name": "prioridade", "tag_bg": "#e5484d", "tag_fg": "#ffffff"}]
COMENTARIOS = {}  # id -> [{id, comment_text, user, date}]
PASTAS = {"901316256175": ["DUE | Container"], "901316256189": ["EP | Arena", "EP | Fundação", "ALV | Quadratto (Leilão)", "LIB | Now (Matsu I)"],
          "901318303880": ["GAD | Martim Afonso", "GAD | Guadalupe"], "901317865156": ["EP | R05 | Cronograma Padrão Make It CWB"]}


# Docs do ClickUp (API v3), só leitura: espaço INC | Gestão de Projetos Inc. e um Doc de outro espaço (deve ser ignorado)
ESPACO_DOCS = "90131662261"
PASTAS_DOCS = [{"id": "901318216614", "name": "Documentos"}, {"id": "1400450000005193", "name": "Make it - Comitê de Gestão de Projetos de Incorporação"}]
def _ms(dias): return int(time.time() * 1000) - dias * 86400000
def _rel(semana, atraso, destaque):
    return f"""Cronograma: https://app.clickup.com/9013344143/v/li/901321778134

## Resumo da semana
O cronograma tem **{atraso} Etapas em atraso** em relação à linha de base. {destaque}

## Pontos de atenção
- **Registro de Incorporação**: término passou de 28/11 para 12/12 (+14 d). A Etapa define o início da Comercialização.
- **Projeto Legal**: 3 subtarefas vencidas sem atualização há mais de 10 dias.
- Etapa *Aprovação Ambiental* com datas fora das subtarefas (a mãe termina 2 dias antes da última filha).

## Caminho crítico
| Etapa | Término | Δ LB |
|---|---|---|
| Registro de Incorporação | 12/12/2026 | +14 d |
| Lançamento | 20/02/2027 | +9 d |

## Sugestões para a reunião de terça
- [ ] Confirmar com o Jurídico a nova data do Registro
- [ ] Atualizar as subtarefas vencidas do Projeto Legal
- [x] Conferir a LB do Lançamento

> Relatório gerado pela rotina semanal do Claude em {semana}. Leia com crítica: confira os números no cronograma.
"""
DOC_PAGINAS = {
    "ia-001": [
        {"id": "ia-p1", "name": "Cronograma para testes PMO", "content": "Cronograma: https://app.clickup.com/9013344143/v/li/901321778134\n\nRelatórios semanais deste empreendimento.", "date_created": _ms(30), "date_updated": _ms(1),
         "pages": [{"id": "ia-p1-%d" % i, "name": d, "content": _rel(d, a, x), "date_created": _ms(1 + 7 * i), "date_updated": _ms(1 + 7 * i), "pages": []}
                   for i, (d, a, x) in enumerate([("07/12/2026", 4, "Duas Etapas entraram em atraso nesta semana."), ("30/11/2026", 2, "Semana estável, sem novas mudanças de término."), ("23/11/2026", 2, "O Projeto Legal foi concluído com 3 dias de atraso.")])]},
        {"id": "ia-p2", "name": "Arena", "content": "Relatórios do Arena.", "date_created": _ms(30), "date_updated": _ms(1), "pages": []},
    ],
    "8cktdwf-54133": [
        {"id": "pg-a", "name": "Anotações reuniões", "content": "Índice das anotações de reuniões da GPI.", "date_created": _ms(200), "date_updated": _ms(20), "pages": [
            {"id": "pg-a1", "name": "Sala de guerra - Arbo 07/10", "content": "# Sala de guerra – Arbo\n\n**Participantes:** Eduardo, Lidia, Isabela\n\n## Decisões\n1. Antecipar o protocolo na prefeitura\n2. Revisar o fluxo do Registro\n\n## Encaminhamentos\n- [ ] Lidia: atualizar o cronograma até 10/10\n- [x] Isabela: enviar a minuta", "date_created": _ms(60), "date_updated": _ms(58), "pages": []},
            {"id": "pg-a2", "name": "Reuniões Engenharia", "content": "Pauta fixa: entregas das obras.", "date_created": _ms(150), "date_updated": _ms(40), "pages": [
                {"id": "pg-a21", "name": "Bravo - Entrega 24/06/26", "content": "Entrega com **12 pendências** de vistoria.\n\n- Fachada\n- Elevadores\n  - Laudo do elevador 2", "date_created": _ms(160), "date_updated": _ms(160), "pages": []}]},
        ]}],
    "8cktdwf-109193": [{"id": "pg-c", "name": "17/11/2026 - Comitê de Gestão de Projetos de Incorporação - Make It", "content": "## Pauta\n- Cronogramas em atraso\n- Lançamentos de 2027\n\nVer o [Painel de Controle](https://ewmr.github.io/dashboard_incorporacao/).", "date_created": _ms(20), "date_updated": _ms(19), "pages": []}],
    "wiki-1": [{"id": "pg-w", "name": "Sumário", "content": "Wiki", "date_created": _ms(300), "date_updated": _ms(300), "pages": []}],
}
DOCS = [
    {"id": "ia-001", "name": "Relatórios semanais da GPI (IA)", "parent": {"id": "901318216614", "type": 5}, "date_created": _ms(30), "date_updated": _ms(1), "deleted": False, "archived": False},
    {"id": "8cktdwf-54133", "name": "Anotações de reuniões", "parent": {"id": "901318216614", "type": 5}, "date_created": _ms(200), "date_updated": _ms(20), "deleted": False, "archived": False},
    {"id": "8cktdwf-109193", "name": "17/11/2026 - Comitê de Gestão de Projetos de Incorporação - Make It", "parent": {"id": "1400450000005193", "type": 5}, "date_created": _ms(20), "date_updated": _ms(19), "deleted": False, "archived": False},
    {"id": "wiki-1", "name": "Wiki ClickUp Grupo Gadens", "parent": {"id": "901315333476", "type": 5}, "date_created": _ms(300), "date_updated": _ms(2), "deleted": False, "archived": False},
]

PRED = "8930bf39-a9af-4c94-9a12-0e416f6f8a93"

def vinculos_exemplo():
    """Encadeia, dentro de cada grupo (Etapas; subtarefas de uma mesma mãe), cada tarefa à anterior que termina antes
    de ela começar, com a folga atual como defasagem. Só para a simulação ter setas e cascata."""
    grupos, out = {}, {}
    for t in SEMENTE:
        if t.get("start_date") and t.get("due_date"): grupos.setdefault(t.get("parent"), []).append(t)
    dia = lambda ms: (int(ms) - 3 * 3600000) // 86400000
    for g in grupos.values():
        g.sort(key=lambda t: int(t["start_date"]))
        for a, b in zip(g, g[1:]):
            folga = dia(b["start_date"]) - dia(a["due_date"]) - 1
            if folga >= 0: out[b["id"]] = a["id"] + (f" TI {folga}d" if folga else "")
    return out
EXEMPLO = vinculos_exemplo()
# datas trazidas para perto de hoje (a semente é de 2025) e status coerente com as datas
_ini = min(int(t["start_date"]) for t in SEMENTE if t.get("start_date"))
DESLOC = (int(time.time() * 1000) - 45 * 86400000 - _ini) // 86400000 * 86400000
def status_por_data(t, agora):
    if t["status"]["type"] in ("done", "closed"): return t["status"]
    ini, fim = int(t.get("start_date") or 0), int(t.get("due_date") or 0)
    nome = "em aberto" if ini and ini > agora else "em atraso" if fim and fim < agora else "em progresso"
    return {"status": nome, "type": "open" if nome == "em aberto" else "custom"}
ALTERADAS = {}  # id -> {"start_date", "due_date", "campos": {id: valor}, "date_updated"}

def tarefas():
    out = []
    for k, t in enumerate(SEMENTE):
        t = dict(t)
        for c in ("start_date", "due_date"):
            if t.get(c): t[c] = str(int(t[c]) + DESLOC)
        t["status"] = status_por_data(t, int(time.time() * 1000))
        alt = ALTERADAS.get(t["id"], {})
        if t["id"] in EXEMPLO and PRED not in alt.get("campos", {}):
            t["custom_fields"] = [c for c in t["custom_fields"] if c["id"] != PRED] + [{"id": PRED, "value": EXEMPLO[t["id"]]}]
        for c in ("start_date", "due_date", "date_updated"):
            if c in alt: t[c] = alt[c]
        if "status" in alt:
            st = next((x for x in STATUSES if x["status"] == alt["status"]), None)
            if st: t["status"] = {"status": st["status"], "type": st["type"]}
        if alt.get("campos"):
            t["custom_fields"] = [dict(c, value=alt["campos"].get(c["id"], c.get("value"))) for c in t["custom_fields"]]
            ja = {c["id"] for c in t["custom_fields"]}
            t["custom_fields"] += [{"id": i, "value": v} for i, v in alt["campos"].items() if i not in ja]
        t["status"] = {**t["status"], "color": COR_STATUS.get(t["status"]["status"], "#87909e")}
        t["assignees"] = [PESSOAS[k % 4]] + ([PESSOAS[(k + 1) % 4]] if k % 3 == 0 else [])
        if "assignees" in alt: t["assignees"] = [p for p in PESSOAS if p["id"] in alt["assignees"]]
        setor = next((c["value"] for c in t["custom_fields"] if c["id"].startswith("3ae0bace")), None)
        nome = next((n for i, n, _ in SETOR if i == setor), "")
        t["tags"] = [{"name": ("inc - " + nome.lower()) if nome else "inc - geral", "tag_bg": "#7b68ee", "tag_fg": "#ffffff"}]
        if "tags" in alt: t["tags"] = [g for g in TAGS if g["name"] in alt["tags"]]
        t["text_content"] = "Descrição de exemplo da tarefa " + t["name"] if k % 4 == 0 else ""
        t["date_created"] = "1761661182187"
        t.setdefault("date_updated", "1761661182187")
        t["list"] = {"id": "901321778134"}
        out.append(t)
    return out

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def responde(self, dados, status=200):
        b = json.dumps(dados, ensure_ascii=False).encode()
        self.send_response(status); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p = self.path.split("?")[0]
        if p.startswith("/api/v3/"):
            p = p.removeprefix("/api/v3")
            if re.fullmatch(r"/workspaces/\d+/docs", p):
                return self.responde({"docs": DOCS, "next_cursor": None})
            if m := re.fullmatch(r"/workspaces/\d+/docs/([\w-]+)/pages", p):
                return self.responde(DOC_PAGINAS[m[1]]) if m[1] in DOC_PAGINAS else self.responde({"err": "doc não encontrado"}, 404)
            return self.responde({"err": "rota v3 não simulada " + p}, 404)
        p = p.removeprefix("/api/v2")
        if p == "/space/%s/folder" % ESPACO_DOCS:
            return self.responde({"folders": PASTAS_DOCS})
        if m := re.fullmatch(r"/folder/(\d+)/list", p):
            nomes = PASTAS.get(m[1], [])
            return self.responde({"lists": [{"id": str(900000000000 + zlib.crc32(n.encode()) % 99999), "name": n, "task_count": 30} for n in nomes]})
        if m := re.fullmatch(r"/list/(\d+)", p):
            return self.responde({"id": m[1], "name": "Cronograma para testes PMO" if m[1] == "901321778134" else "EP | Arena (simulada)", "statuses": STATUSES, "space": {"id": "90130000"}})
        if re.fullmatch(r"/list/\d+/member", p):
            return self.responde({"members": PESSOAS + [{"id": 5, "username": "Rafael Pinheiro", "initials": "RP", "color": "#0091ff"}]})
        if re.fullmatch(r"/space/\d+/tag", p):
            return self.responde({"tags": TAGS})
        if m := re.fullmatch(r"/task/(\w+)/comment", p):
            base = [{"id": "c0", "comment_text": "Protocolo enviado à prefeitura, aguardando retorno.", "user": PESSOAS[0], "date": str(int(time.time() * 1000) - 3 * 86400000), "reply_count": 0}]
            return self.responde({"comments": COMENTARIOS.get(m[1], []) + base})
        if m := re.fullmatch(r"/task/(\w+)", p):
            t = next((x for x in tarefas() if x["id"] == m[1]), None)
            return self.responde(t) if t else self.responde({"err": "tarefa não encontrada"}, 404)
        if re.fullmatch(r"/list/\d+/field", p):
            return self.responde({"fields": CAMPOS})
        if re.fullmatch(r"/list/\d+/task", p):
            return self.responde({"tasks": tarefas(), "last_page": True})
        self.responde({"err": "rota não simulada " + p}, 404)

    def corpo(self):
        n = int(self.headers.get("content-length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")
    def do_PUT(self):
        p = self.path.split("?")[0].removeprefix("/api/v2")
        if m := re.fullmatch(r"/task/(\w+)", p):
            b, alt = self.corpo(), ALTERADAS.setdefault(m[1], {})
            for c in ("start_date", "due_date"):
                if c in b: alt[c] = str(b[c])
            if "status" in b: alt["status"] = b["status"]
            if "assignees" in b:
                atual = [p["id"] for p in next(x for x in tarefas() if x["id"] == m[1])["assignees"]]
                alt["assignees"] = [i for i in atual if i not in b["assignees"].get("rem", [])] + [i for i in b["assignees"].get("add", []) if i not in atual]
            alt["date_updated"] = str(int(time.time() * 1000))
            return self.responde({"id": m[1]})
        self.responde({"err": "rota não simulada " + p}, 404)
    def do_POST(self):
        p = self.path.split("?")[0].removeprefix("/api/v2")
        if m := re.fullmatch(r"/task/(\w+)/field/([\w-]+)", p):
            alt = ALTERADAS.setdefault(m[1], {})
            alt.setdefault("campos", {})[m[2]] = self.corpo().get("value")
            alt["date_updated"] = str(int(time.time() * 1000))
            return self.responde({})
        if m := re.fullmatch(r"/task/(\w+)/tag/(.+)", p):
            return self.etiqueta(m[1], m[2], True)
        if m := re.fullmatch(r"/task/(\w+)/comment", p):
            b = self.corpo()
            COMENTARIOS.setdefault(m[1], []).insert(0, {"id": "c%d" % time.time_ns(), "comment_text": b.get("comment_text", ""), "user": {"id": 99, "username": "GPI (token)", "initials": "GP", "color": "#555"}, "date": str(int(time.time() * 1000)), "reply_count": 0})
            return self.responde({"id": "ok"})
        self.responde({"err": "rota não simulada " + p}, 404)
    def etiqueta(self, tid, nome, colocar):
        from urllib.parse import unquote
        nome, alt = unquote(nome), ALTERADAS.setdefault(tid, {})
        atual = [g["name"] for g in next(x for x in tarefas() if x["id"] == tid)["tags"]]
        alt["tags"] = [g for g in atual if g != nome] + ([nome] if colocar else [])
        return self.responde({})
    def do_DELETE(self):
        p = self.path.split("?")[0].removeprefix("/api/v2")
        if m := re.fullmatch(r"/task/(\w+)/tag/(.+)", p):
            return self.etiqueta(m[1], m[2], False)
        if m := re.fullmatch(r"/task/(\w+)/field/([\w-]+)", p):
            alt = ALTERADAS.setdefault(m[1], {})
            alt.setdefault("campos", {})[m[2]] = None
            alt["date_updated"] = str(int(time.time() * 1000))
            return self.responde({})
        self.responde({"err": "rota não simulada " + p}, 404)

if __name__ == "__main__":
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8790
    print("API simulada em http://127.0.0.1:%d" % porta)
    HTTPServer(("127.0.0.1", porta), H).serve_forever()

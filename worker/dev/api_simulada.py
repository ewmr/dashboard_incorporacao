"""API do ClickUp simulada, só para desenvolvimento local do aplicativo (wrangler dev com CLICKUP_BASE).

Serve as rotas que o aplicativo usa (/folder/{id}/list, /list/{id}, /list/{id}/field, /list/{id}/task)
a partir de dev/semente-lista-teste.json (fora do git). Toda lista devolve as tarefas da lista de teste.
Uso: python3 dev/api_simulada.py 8790
"""
import json, re, sys, pathlib, zlib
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
    {"id": "1a4d1964-1f3b-44c9-83ed-92a31741656e", "name": "🗓️ Código tarefa", "type": "labels",
     "type_config": {"options": [{"id": "4bb81bb6-53ea-48a0-9be7-92aec9c74643", "label": "leg001", "color": "#FF7FAB"},
                                 {"id": "10e0c8b1-d975-4353-af0a-cfe935608793", "label": "inc001", "color": "#7C4DFF"},
                                 {"id": "df3b541a-f633-426e-bb4d-a1d11bf5f840", "label": "nov001", "color": "#f9d900"}]}},
]
PESSOAS = [{"id": 1, "username": "Lidia Lhose", "initials": "LL", "color": "#7b68ee"}, {"id": 2, "username": "Isabela Raizel", "initials": "IR", "color": "#e5484d"},
           {"id": 3, "username": "Eduardo Rosa", "initials": "ER", "color": "#ff9100"}, {"id": 4, "username": "Nathalia Rodrigues", "initials": "NR", "color": "#30a46c"}]
PASTAS = {"901316256175": ["DUE | Container"], "901316256189": ["EP | Arena", "EP | Fundação", "ALV | Quadratto (Leilão)", "LIB | Now (Matsu I)"],
          "901318303880": ["GAD | Martim Afonso", "GAD | Guadalupe"]}

def tarefas():
    out = []
    for k, t in enumerate(SEMENTE):
        t = dict(t)
        t["status"] = {**t["status"], "color": COR_STATUS.get(t["status"]["status"], "#87909e")}
        t["assignees"] = [PESSOAS[k % 4]] + ([PESSOAS[(k + 1) % 4]] if k % 3 == 0 else [])
        setor = next((c["value"] for c in t["custom_fields"] if c["id"].startswith("3ae0bace")), None)
        nome = next((n for i, n, _ in SETOR if i == setor), "")
        t["tags"] = [{"name": ("inc - " + nome.lower()) if nome else "inc - geral", "tag_bg": "#7b68ee", "tag_fg": "#ffffff"}]
        t["text_content"] = "Descrição de exemplo da tarefa " + t["name"] if k % 4 == 0 else ""
        t["date_created"] = "1761661182187"
        out.append(t)
    return out

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def responde(self, dados, status=200):
        b = json.dumps(dados, ensure_ascii=False).encode()
        self.send_response(status); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p = self.path.split("?")[0].removeprefix("/api/v2")
        if m := re.fullmatch(r"/folder/(\d+)/list", p):
            nomes = PASTAS.get(m[1], [])
            return self.responde({"lists": [{"id": str(900000000000 + zlib.crc32(n.encode()) % 99999), "name": n, "task_count": 30} for n in nomes]})
        if m := re.fullmatch(r"/list/(\d+)", p):
            return self.responde({"id": m[1], "name": "Cronograma para testes PMO" if m[1] == "901321778134" else "EP | Arena (simulada)", "statuses": STATUSES})
        if re.fullmatch(r"/list/\d+/field", p):
            return self.responde({"fields": CAMPOS})
        if re.fullmatch(r"/list/\d+/task", p):
            return self.responde({"tasks": tarefas(), "last_page": True})
        self.responde({"err": "rota não simulada " + p}, 404)

if __name__ == "__main__":
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8790
    print("API simulada em http://127.0.0.1:%d" % porta)
    HTTPServer(("127.0.0.1", porta), H).serve_forever()

/* Validação do JWT do Cloudflare Access (cabeçalho Cf-Access-Jwt-Assertion) em toda rota da API.
   Sem Access configurado (ACCESS_TEAM_DOMAIN e ACCESS_AUD vazios), a API responde 401: nenhuma leitura de dados. */

const b64url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0));
const json = s => JSON.parse(new TextDecoder().decode(b64url(s)));

let cache = { url: null, ate: 0, chaves: null };

async function chaves(certsUrl, fetchFn, agora) {
  if (cache.url === certsUrl && cache.ate > agora) return cache.chaves;
  const r = await fetchFn(certsUrl);
  if (!r.ok) throw new Error("não foi possível ler as chaves do Access");
  const { keys = [] } = await r.json();
  const out = new Map();
  for (const k of keys) {
    if (k.kty !== "RSA") continue;
    out.set(k.kid, await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  cache = { url: certsUrl, ate: agora + 3600e3, chaves: out };
  return out;
}

/**
 * Devolve {email} quando o token é válido; senão {erro}.
 * env.ACCESS_TEAM_DOMAIN: "https://<equipe>.cloudflareaccess.com"; env.ACCESS_AUD: a "Application Audience (AUD) Tag".
 */
export async function validarAccess(request, env, { fetchFn = fetch, agora = Date.now() } = {}) {
  const dominio = (env.ACCESS_TEAM_DOMAIN || "").replace(/\/+$/, ""), aud = env.ACCESS_AUD || "";
  if (!dominio || !aud) return { erro: "Cloudflare Access ainda não configurado" };
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return { erro: "sem credencial do Access" };
  const partes = token.split(".");
  if (partes.length !== 3) return { erro: "credencial malformada" };
  let cab, carga;
  try { cab = json(partes[0]); carga = json(partes[1]); } catch { return { erro: "credencial malformada" }; }
  if (cab.alg !== "RS256") return { erro: "algoritmo não aceito" };
  try {
    const ks = await chaves(`${dominio}/cdn-cgi/access/certs`, fetchFn, agora);
    const k = ks.get(cab.kid);
    if (!k) return { erro: "chave desconhecida" };
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", k, b64url(partes[2]), new TextEncoder().encode(partes[0] + "." + partes[1]));
    if (!ok) return { erro: "assinatura inválida" };
  } catch (e) { return { erro: "falha ao validar: " + e.message }; }
  const s = Math.floor(agora / 1000);
  const auds = Array.isArray(carga.aud) ? carga.aud : [carga.aud];
  if (!auds.includes(aud)) return { erro: "credencial de outra aplicação" };
  if (carga.iss !== dominio) return { erro: "emissor inesperado" };
  if (!carga.exp || carga.exp < s - 30) return { erro: "credencial expirada" };
  if (carga.nbf && carga.nbf > s + 30) return { erro: "credencial ainda não válida" };
  if (!carga.email) return { erro: "credencial sem e-mail" };
  return { email: String(carga.email).toLowerCase() };
}

export const _limparCache = () => { cache = { url: null, ate: 0, chaves: null }; };

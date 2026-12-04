import express from 'express'
import { and, eq } from 'drizzle-orm'
import { db } from '../db/client.js'
import { empresas, leadTrackingVisitors, leadTrackingEvents, lojaEventos } from '../db/schema.js'
import { findOrCreateLeadFromTracking, type MetaDadosLead } from '../lib/leadsTrackingService.js'
import { getConfigTexto } from '../lib/configuracoes.js'

// Rota pública — chamada pelo tracker.js embutido nos sites do grupo (Joitec,
// Odin Tubos, Odin Compressores), fora do /trpc porque não há sessão
// autenticada do CRM nesse contexto. Portada do sistema separado
// odin-tubos-crm--master (server/src/routes/tracking.ts), mesmo contrato de
// payload pra não precisar mudar nada nos sites além da URL base
// (NEXT_PUBLIC_CRM_TRACKING_URL) — ver plano da migração fase 2.
export const trackingRouter = express.Router()

// 'meta_ads_lead' — leads do Meta Ads (Instant Forms) que caem numa
// planilha Google via integração nativa do Meta, e de lá um Apps Script
// manda pra cá (sem telefone/nome direto da Meta API, só o que já está na
// planilha). Mesmo contrato dos outros eventos — vira o `source` do lead,
// pra distinguir dos demais nos relatórios. Pedido do João, 2026-10-15.
const EVENT_TYPES = ['page_view', 'click', 'form_submit', 'ebook_download', 'blog_signup', 'meta_ads_lead'] as const
type EventType = (typeof EVENT_TYPES)[number]

const IDENTIFYING_EVENTS: EventType[] = ['form_submit', 'ebook_download', 'blog_signup', 'meta_ads_lead']

// Só aceita texto (corta tamanho) — vem de uma rota pública.
function texto(v: unknown, max = 300): string | undefined {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined
  const t = String(v).trim()
  return t ? t.slice(0, max) : undefined
}

function lerMetaDados(bruto: unknown): MetaDadosLead | undefined {
  if (!bruto || typeof bruto !== 'object') return undefined
  const m = bruto as Record<string, unknown>
  const respostas: Record<string, string> = {}
  if (m.respostas && typeof m.respostas === 'object') {
    for (const [pergunta, resposta] of Object.entries(m.respostas as Record<string, unknown>).slice(0, 40)) {
      const r = texto(resposta, 1000)
      if (r) respostas[pergunta.slice(0, 200)] = r
    }
  }
  return {
    campanha: texto(m.campanha),
    conjunto: texto(m.conjunto),
    anuncio: texto(m.anuncio),
    formulario: texto(m.formulario),
    plataforma: texto(m.plataforma, 40),
    preenchidoEm: texto(m.preenchidoEm, 60),
    respostas,
  }
}

trackingRouter.post('/events', async (req, res) => {
  const {
    company_id: empresaSlug,
    visitor_uid: visitorUid,
    event_type: eventType,
    page_url: pageUrl,
    page_title: pageTitle,
    metadata = {},
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
  } = req.body ?? {}

  if (!empresaSlug || !visitorUid || !eventType) {
    return res.status(400).json({ error: 'company_id, visitor_uid e event_type são obrigatórios' })
  }
  if (!EVENT_TYPES.includes(eventType)) {
    return res.status(400).json({ error: 'event_type inválido' })
  }

  try {
    const empresa = await db.query.empresas.findFirst({ where: eq(empresas.slug, empresaSlug) })
    if (!empresa) return res.status(400).json({ error: 'company_id desconhecido' })

    const existingVisitor = await db.query.leadTrackingVisitors.findFirst({
      where: and(eq(leadTrackingVisitors.empresaId, empresa.id), eq(leadTrackingVisitors.visitorUid, visitorUid)),
    })

    let visitorId: number
    let leadId: number | null

    if (existingVisitor) {
      visitorId = existingVisitor.id
      leadId = existingVisitor.leadId
      await db
        .update(leadTrackingVisitors)
        .set({
          lastSeenAt: new Date().toISOString(),
          utmSource: existingVisitor.utmSource ?? utmSource ?? null,
          utmMedium: existingVisitor.utmMedium ?? utmMedium ?? null,
          utmCampaign: existingVisitor.utmCampaign ?? utmCampaign ?? null,
        })
        .where(eq(leadTrackingVisitors.id, visitorId))
    } else {
      const inserted = await db.insert(leadTrackingVisitors).values({
        empresaId: empresa.id,
        visitorUid,
        utmSource: utmSource ?? null,
        utmMedium: utmMedium ?? null,
        utmCampaign: utmCampaign ?? null,
      })
      visitorId = Number(inserted.lastInsertRowid)
      leadId = null
    }

    await db.insert(leadTrackingEvents).values({
      visitorId,
      empresaId: empresa.id,
      eventType,
      pageUrl: pageUrl ?? null,
      pageTitle: pageTitle ?? null,
      metadata: JSON.stringify(metadata ?? {}),
    })

    const phone = typeof metadata.phone === 'string' ? metadata.phone : undefined
    const email = typeof metadata.email === 'string' ? metadata.email : undefined
    const name = typeof metadata.name === 'string' ? metadata.name : undefined
    // company/message só vêm preenchidos hoje pelo Apps Script do Meta Ads
    // (ver instruções dadas ao João, 2026-10-15) — o tracker.js do site não
    // manda esses campos, então ficam undefined pros eventos normais.
    const company = typeof metadata.company === 'string' ? metadata.company : undefined
    const message = typeof metadata.message === 'string' ? metadata.message : undefined
    // Script novo do Meta Ads (2026-10-27): cidade, CNPJ e o bloco `meta`
    // (campanha/conjunto/anúncio/formulário/plataforma + todas as respostas
    // do formulário). O script antigo mandava o CNPJ em `company` — se
    // `company` tiver 14 dígitos, trata como CNPJ também.
    const city = typeof metadata.city === 'string' ? metadata.city : undefined
    const cnpj =
      typeof metadata.cnpj === 'string'
        ? metadata.cnpj
        : company && company.replace(/\D/g, '').length === 14
          ? company
          : undefined
    const metaDados = eventType === 'meta_ads_lead' ? lerMetaDados(metadata.meta) : undefined

    if (IDENTIFYING_EVENTS.includes(eventType) && phone) {
      const matchedLeadId = await findOrCreateLeadFromTracking({
        empresaId: empresa.id,
        name,
        phone,
        email,
        company,
        observations: message,
        source: eventType,
        utmCampaign: existingVisitor?.utmCampaign ?? utmCampaign ?? metaDados?.campanha ?? undefined,
        city,
        cnpj,
        metaDados,
      })
      if (matchedLeadId && matchedLeadId !== leadId) {
        await db.update(leadTrackingVisitors).set({ leadId: matchedLeadId }).where(eq(leadTrackingVisitors.id, visitorId))
      }
    }

    res.status(201).json({ ok: true })
  } catch (err) {
    console.error('[tracking/events]', err)
    res.status(500).json({ error: 'erro ao processar evento' })
  }
})

// Comportamento detalhado dos visitantes dos sites (pedido do João,
// 2026-12-04: "a página de rastreio da Compretec pra todas as empresas").
// O tracker.js manda em lotes (fetch keepalive / sendBeacon, que chega como
// text/plain pra não ter preflight) e grava na MESMA tabela loja_eventos que
// a tela "Site — visitantes" já lê. Não cria lead aqui — lead continua
// vindo só pelo /events acima (formulário com telefone), e o visitante é o
// mesmo (odin_visitor_uid), então a tela liga visitante → lead sozinha.
// Rota pública sem assinatura (navegador não guarda segredo): por isso só
// aceita os tipos de site, lote pequeno, limite por IP, e recusa empresa
// que tem loja com chave (Compretec manda assinado por /api/loja/eventos).
const TIPOS_SITE = new Set(['page_view', 'page_leave', 'click', 'form_submit'])
const MAX_LOTE_SITE = 50
const limitePorIp = new Map<string, { inicio: number; n: number }>()
function estourouLimite(ip: string, n: number): boolean {
  const agora = Date.now()
  const l = limitePorIp.get(ip)
  if (!l || agora - l.inicio > 10 * 60_000) {
    if (limitePorIp.size > 20000) limitePorIp.clear()
    limitePorIp.set(ip, { inicio: agora, n })
    return n > 1500
  }
  l.n += n
  return l.n > 1500
}
const numSite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)
function quandoSite(v: unknown): string {
  const d = typeof v === 'string' || typeof v === 'number' ? new Date(v) : null
  const agora = Date.now()
  // Relógio do visitante pode estar errado: fora de ±1 dia, usa a hora de chegada.
  const ok = d && !Number.isNaN(d.getTime()) && Math.abs(d.getTime() - agora) < 86_400_000 ? d : new Date()
  return ok.toISOString().replace('T', ' ').slice(0, 19)
}
function caminhoSite(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).pathname.slice(0, 300)
  } catch {
    return url.split('?')[0].slice(0, 300)
  }
}
const empresaSiteCache = new Map<string, { id: number | null; ate: number }>()
async function empresaDoSite(slug: string): Promise<number | null> {
  const c = empresaSiteCache.get(slug)
  if (c && c.ate > Date.now()) return c.id
  const e = await db.query.empresas.findFirst({ where: eq(empresas.slug, slug), columns: { id: true, slug: true } })
  const id = e && !(await getConfigTexto(`loja_tracking_secret_${e.slug}`)) ? e.id : null
  empresaSiteCache.set(slug, { id, ate: Date.now() + 5 * 60_000 })
  return id
}

trackingRouter.post('/site', express.text({ type: '*/*', limit: '200kb' }), async (req, res) => {
  let dados: { company_id?: unknown; visitor_uid?: unknown; events?: unknown }
  try {
    dados = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})
  } catch {
    return res.status(400).json({ error: 'JSON inválido' })
  }
  const slug = texto(dados.company_id, 60)
  const uid = texto(dados.visitor_uid, 120)
  const eventos = Array.isArray(dados.events) ? (dados.events as Record<string, unknown>[]).slice(0, MAX_LOTE_SITE) : []
  if (!slug || !uid || !eventos.length) return res.status(400).json({ error: 'company_id, visitor_uid e events são obrigatórios' })
  // Atrás do nginx (sem trust proxy) req.ip é sempre o do proxy — usa o X-Forwarded-For.
  const ip = req.header('x-forwarded-for')?.split(',')[0]?.trim() || req.ip || 'x'
  if (estourouLimite(ip, eventos.length)) return res.status(429).json({ error: 'muitos eventos' })
  try {
    const empresaId = await empresaDoSite(slug)
    if (!empresaId) return res.status(400).json({ error: 'company_id desconhecido' })
    let v = await db.query.leadTrackingVisitors.findFirst({ where: and(eq(leadTrackingVisitors.empresaId, empresaId), eq(leadTrackingVisitors.visitorUid, uid)) })
    const primeiro = eventos[0]
    const utm = { utmSource: texto(primeiro.utm_source, 120) ?? null, utmMedium: texto(primeiro.utm_medium, 120) ?? null, utmCampaign: texto(primeiro.utm_campaign, 200) ?? null }
    if (!v) {
      await db.insert(leadTrackingVisitors).values({ empresaId, visitorUid: uid, ...utm }).onConflictDoNothing()
      v = await db.query.leadTrackingVisitors.findFirst({ where: and(eq(leadTrackingVisitors.empresaId, empresaId), eq(leadTrackingVisitors.visitorUid, uid)) })
    } else {
      await db
        .update(leadTrackingVisitors)
        .set({ lastSeenAt: new Date().toISOString(), utmSource: v.utmSource ?? utm.utmSource, utmMedium: v.utmMedium ?? utm.utmMedium, utmCampaign: v.utmCampaign ?? utm.utmCampaign })
        .where(eq(leadTrackingVisitors.id, v.id))
    }
    let novos = 0
    for (const e of eventos) {
      const tipo = texto(e?.event_type, 40)
      const eventId = texto(e?.event_id, 100)
      if (!tipo || !eventId || !TIPOS_SITE.has(tipo)) continue
      const pageUrl = texto(e.page_url, 600)
      const meta = e.metadata && typeof e.metadata === 'object' ? JSON.stringify(e.metadata).slice(0, 2000) : null
      const ins = await db
        .insert(lojaEventos)
        .values({
          empresaId,
          eventId: `site:${eventId}`,
          visitorId: v?.id ?? null,
          visitorUid: uid,
          sessionId: texto(e.session_id, 120) ?? null,
          eventType: tipo,
          ocorreuEm: quandoSite(e.occurred_at),
          pageUrl: pageUrl ?? null,
          pagePath: caminhoSite(pageUrl),
          pageTitle: texto(e.page_title) ?? null,
          referrer: texto(e.referrer, 600) ?? null,
          utmSource: texto(e.utm_source, 120) ?? null,
          utmMedium: texto(e.utm_medium, 120) ?? null,
          utmCampaign: texto(e.utm_campaign, 200) ?? null,
          duracaoMs: numSite(e.duration_ms),
          engajadoMs: numSite(e.engaged_ms),
          elemento: texto(e.element, 200) ?? null,
          metadata: meta,
        })
        .onConflictDoNothing()
      if (ins.rowsAffected) novos++
    }
    res.json({ ok: true, novos })
  } catch (err) {
    console.error('[tracking/site]', err)
    res.status(500).json({ error: 'erro ao gravar' })
  }
})

// Script embutido nos sites via <script src=".../tracker.js" data-company="joitec">.
// Servido como texto puro (em vez de arquivo estático) pra não depender de
// copiar mais uma pasta no Dockerfile — conteúdo idêntico ao
// odin-tubos-crm--master/server/public/tracker.js. A URL da API é resolvida
// pelo próprio script relativa ao <script src>, então nunca tem domínio
// hardcoded aqui — funciona igual em qualquer host que sirva este arquivo.
// String.raw: o script tem regex com barra invertida (\s, \.) — sem raw o
// template literal comeria as barras.
export const TRACKER_JS = String.raw`(function () {
  if (window.__odinTracker) return;
  window.__odinTracker = true;
  const scriptTag = document.currentScript;
  const companyId = scriptTag.dataset.company;
  const endpoint = new URL('/api/tracking/events', scriptTag.src).toString();
  const endpointSite = new URL('/api/tracking/site', scriptTag.src).toString();

  function uuid() {
    try { return crypto.randomUUID(); } catch (e) { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
  }

  function getVisitorUid() {
    try {
      let uid = localStorage.getItem('odin_visitor_uid');
      if (!uid) {
        uid = uuid();
        localStorage.setItem('odin_visitor_uid', uid);
      }
      return uid;
    } catch (e) { return uuid(); }
  }

  function getUtm(param) {
    return new URLSearchParams(window.location.search).get(param) || undefined;
  }

  // ---- Contrato antigo (leads): igual ao de sempre ----
  function send(eventType, metadata) {
    metadata = metadata || {};
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        company_id: companyId,
        visitor_uid: getVisitorUid(),
        event_type: eventType,
        page_url: window.location.href,
        page_title: document.title,
        metadata: metadata,
        utm_source: getUtm('utm_source'),
        utm_medium: getUtm('utm_medium'),
        utm_campaign: getUtm('utm_campaign'),
      }),
    }).catch(function () {}); // tracking nunca deve travar a experiência do usuário
  }

  // page view automático
  send('page_view');

  // clicks em elementos marcados com data-track
  document.addEventListener('click', function (e) {
    const el = e.target.closest && e.target.closest('[data-track]');
    if (el) send('click', { track_id: el.dataset.track, text: el.textContent.trim().slice(0, 80) });
  });

  // formulários marcados com data-track-form
  document.addEventListener('submit', function (e) {
    const form = e.target.closest && e.target.closest('[data-track-form]');
    if (!form) return;
    const data = Object.fromEntries(new FormData(form).entries());
    const phone = data.telefone || data.phone || data.whatsapp || data.celular;
    if (!phone) return; // sem telefone não dá pra criar/vincular lead (name/email sozinhos não bastam)
    send(form.dataset.trackForm || 'form_submit', {
      email: data.email,
      phone: phone,
      name: data.nome || data.name,
    });
  });

  // downloads de ebook: <a data-track-ebook="guia-compressores" href="...">
  document.addEventListener('click', function (e) {
    const el = e.target.closest && e.target.closest('[data-track-ebook]');
    if (el) send('ebook_download', { ebook: el.dataset.trackEbook });
  });

  // ---- Comportamento detalhado (tela Site — visitantes) ----
  // Sem dados pessoais: só páginas, tempo, rolagem, cliques e origem.
  if (navigator.webdriver) {
    window.odinTrack = send;
    return;
  }
  const fila = [];
  const SESSAO_MS = 30 * 60 * 1000;

  function sessao() {
    const agora = Date.now();
    try {
      const s = JSON.parse(localStorage.getItem('odin_sessao') || 'null');
      if (s && s.id && agora - s.ultimo < SESSAO_MS) {
        s.ultimo = agora;
        localStorage.setItem('odin_sessao', JSON.stringify(s));
        return { id: s.id, nova: false };
      }
      const nova = { id: uuid(), ultimo: agora };
      localStorage.setItem('odin_sessao', JSON.stringify(nova));
      return { id: nova.id, nova: true };
    } catch (e) { return { id: 'sem-storage', nova: false }; }
  }

  let ultimoForm = 0;
  function formEnviado(nome) {
    // Site que chama odinTrack('form_submit') depois do <form> conta uma vez só.
    if (Date.now() - ultimoForm < 3000) return;
    ultimoForm = Date.now();
    enfileirar('form_submit', { element: String(nome).slice(0, 80) });
    enviar(true);
  }

  function enfileirar(tipo, extra) {
    const s = sessao();
    const ev = {
      event_id: uuid(),
      event_type: tipo,
      session_id: s.id,
      occurred_at: new Date().toISOString(),
      page_url: window.location.href,
      page_title: document.title,
      utm_source: getUtm('utm_source'),
      utm_medium: getUtm('utm_medium'),
      utm_campaign: getUtm('utm_campaign'),
    };
    if (extra) for (const k in extra) ev[k] = extra[k];
    fila.push(ev);
    if (fila.length >= 10) enviar(false);
  }

  function enviar(saindo) {
    if (!fila.length) return;
    const lote = fila.splice(0, 50);
    const corpo = JSON.stringify({ company_id: companyId, visitor_uid: getVisitorUid(), events: lote });
    if (saindo && navigator.sendBeacon) {
      try {
        if (navigator.sendBeacon(endpointSite, new Blob([corpo], { type: 'text/plain' }))) return;
      } catch (e) {}
    }
    fetch(endpointSite, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: corpo, keepalive: true }).catch(function () {});
  }
  setInterval(function () { enviar(false); }, 5000);

  // Página atual: tempo total, tempo com atenção (aba visível + mexeu nos
  // últimos 30s) e quanto rolou.
  let pagina = null;
  let ultimaAtividade = Date.now();
  let ultimoTique = Date.now();

  function rolagem() {
    const doc = document.documentElement;
    const alto = Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0);
    const visto = (window.scrollY || doc.scrollTop || 0) + window.innerHeight;
    return alto > 0 ? Math.min(100, Math.round((visto / alto) * 100)) : 100;
  }

  function tique() {
    const agora = Date.now();
    if (pagina && !pagina.saiu && document.visibilityState === 'visible' && agora - ultimaAtividade < 30000) {
      pagina.engajado += Math.min(agora - ultimoTique, 5000);
    }
    ultimoTique = agora;
  }
  setInterval(tique, 1000);

  function atividade() {
    tique();
    ultimaAtividade = Date.now();
    if (pagina) pagina.rolou = Math.max(pagina.rolou, rolagem());
  }
  ['scroll', 'mousemove', 'keydown', 'touchstart', 'click'].forEach(function (ev) {
    window.addEventListener(ev, atividade, { passive: true });
  });

  function sairDaPagina() {
    if (!pagina || pagina.saiu) return;
    tique();
    pagina.saiu = true;
    fila.push({
      event_id: uuid(),
      event_type: 'page_leave',
      session_id: sessao().id,
      occurred_at: new Date().toISOString(),
      page_url: pagina.url,
      page_title: pagina.titulo,
      duration_ms: Date.now() - pagina.inicio,
      engaged_ms: Math.min(pagina.engajado, Date.now() - pagina.inicio),
      metadata: { rolou: pagina.rolou },
    });
  }

  function novaPagina() {
    const s = sessao();
    pagina = { url: window.location.href, caminho: window.location.pathname + window.location.search, titulo: document.title, inicio: Date.now(), engajado: 0, rolou: rolagem(), saiu: false };
    ultimaAtividade = Date.now();
    enfileirar('page_view', { referrer: s.nova || !anterior ? document.referrer || undefined : anterior });
    anterior = window.location.href;
    // Título do Next.js troca um instante depois da rota.
    setTimeout(function () { if (pagina) pagina.titulo = document.title; }, 400);
  }
  let anterior = null;
  novaPagina();

  // Troca de rota sem recarregar (Next.js): pushState/replaceState/voltar.
  function talvezMudouRota() {
    const caminho = window.location.pathname + window.location.search;
    if (pagina && caminho === pagina.caminho) return;
    sairDaPagina();
    setTimeout(novaPagina, 300);
  }
  ['pushState', 'replaceState'].forEach(function (m) {
    const orig = history[m];
    history[m] = function () {
      const r = orig.apply(this, arguments);
      talvezMudouRota();
      return r;
    };
  });
  window.addEventListener('popstate', talvezMudouRota);

  // Saiu do site / trocou de aba / fechou: registra a saída e manda tudo.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      sairDaPagina();
      enviar(true);
    }
  });
  window.addEventListener('pagehide', function () {
    sairDaPagina();
    enviar(true);
  });

  // Todo clique em link/botão: WhatsApp, telefone, e-mail, link de fora ou botão.
  function tipoDoClique(el) {
    const href = (el.getAttribute && el.getAttribute('href')) || '';
    if (/wa\.me|whatsapp/i.test(href)) return 'whatsapp';
    if (/^tel:/i.test(href)) return 'telefone';
    if (/^mailto:/i.test(href)) return 'email';
    if (href && /^https?:/i.test(href)) {
      try { if (new URL(href).hostname !== window.location.hostname) return 'link_externo'; } catch (e) {}
    }
    if (el.tagName === 'A' && href) return 'link';
    return 'botao';
  }
  document.addEventListener('click', function (e) {
    const el = e.target.closest && e.target.closest('a,button,[role="button"],[data-track],input[type="submit"]');
    if (!el) return;
    const tipo = tipoDoClique(el);
    const texto = (el.dataset.track || el.getAttribute('aria-label') || el.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const href = (el.getAttribute('href') || '').slice(0, 200);
    const nome = texto || (tipo === 'whatsapp' ? 'WhatsApp' : tipo === 'telefone' ? 'Telefone' : href || '(sem nome)');
    enfileirar('click', { element: nome, metadata: { tipo: tipo, href: tipo === 'whatsapp' || tipo === 'telefone' || tipo === 'email' ? undefined : href || undefined } });
    if (tipo !== 'botao' && tipo !== 'link') enviar(true);
  }, true);

  // Formulário enviado (qualquer um) — sem os dados digitados.
  document.addEventListener('submit', function (e) {
    const form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    const nome = form.dataset.trackForm || form.getAttribute('name') || form.id || (form.getAttribute('aria-label')) || 'formulário';
    formEnviado(nome);
  }, true);

  // Disparo manual dos sites: segue o contrato antigo; form_submit/ebook
  // também contam no comportamento.
  window.odinTrack = function (eventType, metadata) {
    send(eventType, metadata);
    if (eventType === 'form_submit' || eventType === 'ebook_download') {
      formEnviado(eventType === 'ebook_download' ? 'E-book' : (metadata && (metadata.formulario || metadata.form)) || 'formulário');
    }
  };
})();
`

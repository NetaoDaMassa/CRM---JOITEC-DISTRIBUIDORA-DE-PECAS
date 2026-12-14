// Calendário de datas do marketing (João, 2026-12-11).
//  - garantirAno: anota sozinho aniversários, tempo de casa e datas do ano
//  - o João (superAdmin) programa → vira tarefa do marketing com prazo
//  - no dia, o CRM mostra o recado (tabela recados); grupos e redes a equipe marca
import { and, eq, inArray, isNull, lte } from 'drizzle-orm'
import { db } from '../db/client.js'
import { empresas, funcaoTemplates, funcoes, mktColaboradores, mktDatas, notifications, recadoDestinatarios, recados, users } from '../db/schema.js'
import { agoraSqlite, ehDiaNaoUtil, hojeBr, hojeBrString } from './dataBr.js'
import { datasDoAno } from './calendarioMktDatas.js'

export type Colab = typeof mktColaboradores.$inferSelect
export type DataMkt = typeof mktDatas.$inferSelect
export type Alvo = { tipo: 'todas' } | { tipo: 'empresas'; ids: number[] }

const dia = (s: string) => new Date(`${s}T12:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
export function somarDias(s: string, n: number) {
  const d = dia(s)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}
/** Dia útil: o próprio dia ou o mais perto, pra frente (1) ou pra trás (-1). */
export function diaUtil(s: string, sentido: 1 | -1) {
  let r = s
  for (let i = 0; i < 20 && ehDiaNaoUtil(dia(r)); i++) r = somarDias(r, sentido)
  return r
}
/** Arte pronta 2 dias antes; começar `antecedencia` dias antes. Nunca em dia sem expediente. */
export function prazos(d: { recadoData: string; antecedencia: number }) {
  return { comecar: diaUtil(somarDias(d.recadoData, -Math.max(2, d.antecedencia)), -1), prontaAte: diaUtil(somarDias(d.recadoData, -2), -1) }
}
// Aniversário no fim de semana aparece na segunda; data comemorativa, na sexta antes.
export const diaDoRecado = (tipo: string, data: string) => diaUtil(data, tipo === 'aniversario' || tipo === 'tempo_casa' ? 1 : -1)

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ')
export const normNome = norm
const LIGACOES = new Set(['da', 'de', 'do', 'das', 'dos', 'e'])
export function nomeBonito(bruto: string) {
  return norm(bruto) && bruto.replace(/\(.*?\)/g, '').replace(/\s-\s.*$/, '').trim().toLowerCase().split(/\s+/).map((p) => (LIGACOES.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(' ')
}
/** "Maria Izadora Lenzi de Moraes" → "Maria Izadora" (o João pode trocar na tela). */
export function nomeCurto(nome: string) {
  const p = nome.split(' ')
  const segundo = p.findIndex((x, i) => i > 0 && !LIGACOES.has(x.toLowerCase()))
  return segundo > 0 ? p.slice(0, segundo + 1).join(' ') : nome
}

function dataNoAno(base: string, ano: number) {
  const md = base.slice(5)
  if (md === '02-29' && new Date(Date.UTC(ano, 1, 29)).getUTCMonth() !== 1) return `${ano}-02-28`
  return `${ano}-${md}`
}

function datasDoColaborador(c: Colab, ano: number) {
  const L: (typeof mktDatas.$inferInsert)[] = []
  if (c.nascimento) {
    const data = dataNoAno(c.nascimento, ano)
    L.push({
      chave: `aniv:${c.id}:${ano}`, tipo: 'aniversario', titulo: `Aniversário — ${c.apelido}`, data, colaboradorId: c.id, recadoData: diaDoRecado('aniversario', data), antecedencia: 7,
      recadoTitulo: `🎂 Parabéns, ${c.apelido}!`,
      recadoTexto: `Hoje comemoramos o aniversário de ${c.apelido}! Muita saúde, alegria e sucesso. Deixe o seu parabéns! 🎉`,
      legenda: `🎂 Parabéns, ${c.apelido}! 🎉\n\nQue seu novo ciclo venha cheio de saúde, alegria e conquistas. É um orgulho ter você no nosso time!\n\n#GrupoOdin #TimeOdin #Aniversário`,
    })
  }
  const anos = c.admissao ? ano - Number(c.admissao.slice(0, 4)) : 0
  if (c.admissao && anos >= 1) {
    const data = dataNoAno(c.admissao, ano)
    const q = `${anos} ${anos === 1 ? 'ano' : 'anos'}`
    L.push({
      chave: `casa:${c.id}:${ano}`, tipo: 'tempo_casa', titulo: `${q} de casa — ${c.apelido}`, data, colaboradorId: c.id, recadoData: diaDoRecado('tempo_casa', data), antecedencia: 7,
      recadoTitulo: `🏆 ${c.apelido}: ${q} de casa!`,
      recadoTexto: `Hoje ${c.apelido} completa ${q} com a gente. Obrigado pela dedicação e por fazer parte dessa história! 👏`,
      legenda: `🏆 ${q} de casa! 👏\n\nHoje é dia de agradecer ${c.apelido} por fazer parte da nossa história. Obrigado pela parceria e dedicação!\n\n#GrupoOdin #TempoDeCasa #TimeOdin`,
    })
  }
  return L
}

// Cria o que falta do ano e acerta o que mudou (nome, data). Não mexe no que já saiu.
export async function garantirAno(ano: number) {
  const ativos = await db.query.mktColaboradores.findMany({ where: eq(mktColaboradores.ativo, true) })
  const novas: (typeof mktDatas.$inferInsert)[] = [
    ...datasDoAno(ano).map((d) => ({
      chave: `ano:${d.slug}:${ano}`, tipo: d.tipo, titulo: d.titulo, data: d.data, publico: d.publico ?? '', obs: d.obs ?? '',
      recadoData: diaDoRecado(d.tipo, d.data), antecedencia: d.grande ? 45 : d.tipo === 'funcao' ? 15 : 20,
      recadoTitulo: d.titulo, recadoTexto: d.texto, legenda: d.texto,
      ...(d.tipo === 'funcao' && d.publico?.startsWith('Clientes') ? { noCrm: false, nosGrupos: false } : {}),
    })),
    ...ativos.flatMap((c) => datasDoColaborador(c, ano)),
  ]
  const ja = new Set((await db.select({ chave: mktDatas.chave }).from(mktDatas)).map((x) => x.chave))
  const faltam = novas.filter((n) => !ja.has(n.chave!))
  for (let i = 0; i < faltam.length; i += 20) await db.insert(mktDatas).values(faltam.slice(i, i + 20)).onConflictDoNothing()
}

/** Depois de editar a pessoa: refaz as datas dela que ainda não saíram. */
export async function refazerColaborador(id: number) {
  const c = await db.query.mktColaboradores.findFirst({ where: eq(mktColaboradores.id, id) })
  if (!c) return
  const atuais = await db.query.mktDatas.findMany({ where: eq(mktDatas.colaboradorId, id) })
  const anos = new Set(atuais.filter((a) => a.chave).map((a) => Number(a.data.slice(0, 4))))
  anos.add(hojeBr().getUTCFullYear())
  anos.add(hojeBr().getUTCFullYear() + 1)
  const certas = new Map([...anos].flatMap((a) => datasDoColaborador(c, a)).map((d) => [d.chave!, d]))
  for (const a of atuais) {
    if (!a.chave || a.recadoId || a.gruposEm || a.redesEm) continue
    const nova = certas.get(a.chave)
    if (!nova) await db.delete(mktDatas).where(eq(mktDatas.id, a.id))
    // Se a pessoa ajustou o texto na mão, o texto dela fica.
    else if (nova.data !== a.data || nova.titulo !== a.titulo)
      await db.update(mktDatas).set({
        titulo: nova.titulo,
        ...(nova.data !== a.data ? { data: nova.data, recadoData: nova.recadoData } : {}),
        ...(nova.titulo !== a.titulo ? { recadoTitulo: nova.recadoTitulo, recadoTexto: nova.recadoTexto, legenda: nova.legenda } : {}),
      }).where(eq(mktDatas.id, a.id))
  }
  if (c.ativo) for (const d of certas.values()) await db.insert(mktDatas).values(d).onConflictDoNothing()
}

export async function colaboradorDoUsuario(userId: number, nome: string, nascimento?: string, admissao?: string) {
  const u = await db.select({ empresa: empresas.nome, funcao: funcoes.nome, molde: funcaoTemplates.nome }).from(users)
    .innerJoin(empresas, eq(empresas.id, users.empresaId))
    .leftJoin(funcoes, eq(funcoes.id, users.funcaoId)).leftJoin(funcaoTemplates, eq(funcaoTemplates.id, users.funcaoTemplateId))
    .where(eq(users.id, userId))
  const todos = await db.query.mktColaboradores.findMany()
  // Já estava na planilha? Só liga na conta (não duplica o aniversário).
  const igual = todos.find((c) => c.userId === userId) ?? todos.find((c) => !c.userId && norm(c.nome) === norm(nome))
  let id: number
  if (igual) {
    id = igual.id
    await db.update(mktColaboradores).set({ userId, ativo: true, nascimento: nascimento ?? igual.nascimento, admissao: admissao ?? igual.admissao }).where(eq(mktColaboradores.id, id))
  } else {
    const bonito = nomeBonito(nome) || nome
    const [n] = await db.insert(mktColaboradores).values({ nome: bonito, apelido: nomeCurto(bonito), userId, empresa: u[0]?.empresa ?? '', cargo: u[0]?.funcao ?? u[0]?.molde ?? '', nascimento: nascimento ?? null, admissao: admissao ?? null }).returning({ id: mktColaboradores.id })
    id = n.id
  }
  await refazerColaborador(id)
  return id
}

// ── No dia ──
async function quemRecebe(alvo: Alvo) {
  const rows = await db.select({ id: users.id, nome: users.name, empresaId: users.empresaId, empresa: empresas.nome, molde: funcaoTemplates.nome, funcao: funcoes.nome }).from(users)
    .innerJoin(empresas, eq(empresas.id, users.empresaId))
    .leftJoin(funcaoTemplates, eq(funcaoTemplates.id, users.funcaoTemplateId)).leftJoin(funcoes, eq(funcoes.id, users.funcaoId))
    .where(eq(users.isActive, true))
  // Login de TV fica de fora: o aviso cobriria o telão até alguém clicar.
  return rows.filter((r) => ![r.molde, r.funcao].some((n) => /painel/i.test(n ?? '')) && (alvo.tipo === 'todas' || alvo.ids.includes(r.empresaId)))
}

export function lerAlvo(s: string): Alvo {
  try { const a = JSON.parse(s); if (a?.tipo === 'empresas' && Array.isArray(a.ids) && a.ids.length) return a } catch { /* usa todas */ }
  return { tipo: 'todas' }
}

async function dispararRecadosDoDia(hoje: string) {
  const linhas = await db.select({ d: mktDatas, ativo: mktColaboradores.ativo, contaAtiva: users.isActive }).from(mktDatas)
    .leftJoin(mktColaboradores, eq(mktColaboradores.id, mktDatas.colaboradorId))
    .leftJoin(users, eq(users.id, mktColaboradores.userId))
    .where(and(eq(mktDatas.situacao, 'programada'), eq(mktDatas.noCrm, true), eq(mktDatas.recadoData, hoje), isNull(mktDatas.recadoId), isNull(mktDatas.recadoEm)))
  for (const { d, ativo, contaAtiva } of linhas) {
    // Saiu da empresa (inativo na lista ou conta do CRM desligada): não parabeniza.
    if (d.colaboradorId && (ativo === false || contaAtiva === false)) continue
    if (!d.recadoTitulo.trim()) continue
    const alvo = lerAlvo(d.alvo)
    const pessoas = await quemRecebe(alvo)
    if (!pessoas.length) continue
    await db.transaction(async (tx) => {
      const [r] = await tx.insert(recados).values({
        autorId: null, autorNome: 'Marketing', titulo: d.recadoTitulo, mensagem: d.recadoTexto, imagens: d.imagens, alvo: alvo.tipo,
        alvoDescricao: alvo.tipo === 'todas' ? 'Todas as empresas' : [...new Set(pessoas.map((p) => p.empresa))].join(', '), expiraEm: hoje,
      }).returning({ id: recados.id })
      await tx.insert(recadoDestinatarios).values(pessoas.map((p) => ({ recadoId: r.id, userId: p.id, userNome: p.nome, empresaNome: p.empresa })))
      await tx.update(mktDatas).set({ recadoId: r.id, recadoEm: agoraSqlite() }).where(eq(mktDatas.id, d.id))
    })
  }
}

async function avisarEquipe(hoje: string) {
  if (ehDiaNaoUtil(dia(hoje))) return
  const linhas = await db.query.mktDatas.findMany({ where: and(eq(mktDatas.situacao, 'programada'), lte(mktDatas.recadoData, somarDias(hoje, 120))) })
  for (const d of linhas) {
    if (!d.responsavelId || d.recadoData < somarDias(hoje, -5)) continue
    const p = prazos(d)
    const feitos = new Set(d.avisos.split(',').filter(Boolean))
    const br = (s: string) => s.slice(8) + '/' + s.slice(5, 7)
    let tipo = '', titulo = '', msg = ''
    const falta = [d.nosGrupos && !d.gruposEm && 'grupos', d.nasRedes && !d.redesEm && 'redes sociais'].filter(Boolean)
    if (d.recadoData <= hoje) {
      if (falta.length) { tipo = 'hoje'; titulo = '📅 Hoje é dia de postar'; msg = `${d.titulo}: falta postar em ${falta.join(' e ')}.` }
    } else if (!d.arteEm && p.prontaAte < hoje) { tipo = 'atrasada'; titulo = '⚠️ Arte atrasada'; msg = `${d.titulo} (${br(d.recadoData)}): a arte era para ${br(p.prontaAte)}.` }
    else if (!d.arteEm && p.comecar <= hoje) { tipo = 'comecar'; titulo = '🎨 Hora de começar a arte'; msg = `${d.titulo} é dia ${br(d.recadoData)}. Deixe pronta até ${br(p.prontaAte)}.` }
    if (!tipo || feitos.has(tipo)) continue
    feitos.add(tipo)
    await db.insert(notifications).values({ vendedorId: d.responsavelId, type: 'marketing_data', title: titulo, message: msg })
    await db.update(mktDatas).set({ avisos: [...feitos].join(',') }).where(eq(mktDatas.id, d.id))
  }
}

let rodando = false
let anoGarantido = ''
export async function rotinaCalendarioMkt() {
  if (rodando) return
  rodando = true
  try {
    const hoje = hojeBrString()
    if (anoGarantido !== hoje) {
      const ano = Number(hoje.slice(0, 4))
      await garantirAno(ano)
      await garantirAno(ano + 1)
      anoGarantido = hoje
    }
    await dispararRecadosDoDia(hoje)
    await avisarEquipe(hoje)
  } finally {
    rodando = false
  }
}

// ── Importar a planilha de colaboradores ──
type Linha = { nome: string; empresa: string; cargo: string; setor: string; nascimento: string | null; admissao: string | null }
export function lerPlanilha(rows: unknown[][]): Linha[] {
  const data = (v: unknown): string | null => {
    if (v instanceof Date) return iso(new Date(v.getTime() + 12 * 3_600_000))
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v ?? '').trim())
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
  }
  const t = (v: unknown) => String(v ?? '').trim()
  const L: Linha[] = []
  let empresa = '', col: Record<string, number> | null = null
  for (const r of rows) {
    const tits = r.map((x) => norm(t(x)))
    const emp = r.map(t).find((x) => /^\d+ - .+CNPJ/i.test(x))
    if (emp) { empresa = nomeBonito(emp.replace(/^\d+ - /, '').replace(/\s*-\s*CNPJ.*$/i, '').replace(/\bLTDA\b.*/i, '')); col = null; continue }
    if (tits.some((x) => x.startsWith('nome'))) {
      const acha = (re: RegExp) => tits.findIndex((x) => re.test(x))
      col = { nome: acha(/^nome/), adm: acha(/admiss/), nasc: acha(/nasc/), cargo: acha(/^cargo/), setor: acha(/^setor/) }
      continue
    }
    if (tits.includes('pj')) { empresa = 'PJ'; col = { nome: tits.indexOf('pj'), adm: 3, nasc: 4, cargo: 5, setor: 6 }; continue }
    if (!col) continue
    const bruto = t(r[col.nome])
    if (!bruto || /^total\b/i.test(bruto) || /^total\b/i.test(t(r[0]))) continue
    const pega = (i: number) => (i >= 0 ? r[i] : null)
    const cargo = t(pega(col.cargo))
    L.push({ nome: nomeBonito(bruto), empresa, cargo: cargo ? nomeBonito(cargo.replace(/\s*\(\w\)/g, '')) : '', setor: t(pega(col.setor)), nascimento: data(pega(col.nasc)), admissao: data(pega(col.adm)) })
  }
  return L
}

export async function importarColaboradores(linhas: Linha[]) {
  const avisos: string[] = []
  const br = (s: string | null) => (s ? s.split('-').reverse().join('/') : 'sem data')
  // Mesma pessoa em duas empresas: vale uma vez, com a admissão mais antiga.
  const unicas = new Map<string, Linha>()
  for (const l of linhas) {
    const k = norm(l.nome)
    const o = unicas.get(k)
    if (!o) { unicas.set(k, { ...l }); continue }
    const menor = [o.admissao, l.admissao].filter(Boolean).sort()[0] ?? null
    avisos.push(`${l.nome} aparece 2 vezes na planilha (admissão ${br(o.admissao)} e ${br(l.admissao)}). Usei ${br(menor)}.`)
    o.admissao = menor
  }
  const existentes = await db.query.mktColaboradores.findMany()
  const contas = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.isActive, true))
  const usados = new Set(existentes.map((e) => e.userId).filter(Boolean))
  const conta = (nome: string) => {
    const a = norm(nome).split(' ')
    const c = contas.filter((u) => { const b = norm(u.name).split(' '); return b.length > 1 && b.every((x) => a.includes(x)) })
    return c.length === 1 && !usados.has(c[0].id) ? c[0].id : null
  }
  let novos = 0, atualizados = 0
  const tocados = new Set<number>()
  for (const l of unicas.values()) {
    const e = existentes.find((x) => norm(x.nome) === norm(l.nome))
    if (e) {
      tocados.add(e.id)
      // Nunca apaga o que o João arrumou na mão; só completa o que está vazio.
      const set = { nascimento: e.nascimento ?? l.nascimento, admissao: e.admissao ?? l.admissao, cargo: e.cargo || l.cargo, setor: e.setor || l.setor, empresa: e.empresa || l.empresa }
      if (set.nascimento !== e.nascimento || set.admissao !== e.admissao || set.cargo !== e.cargo || set.setor !== e.setor || set.empresa !== e.empresa) {
        await db.update(mktColaboradores).set(set).where(eq(mktColaboradores.id, e.id))
        await refazerColaborador(e.id)
        atualizados++
      }
      if (l.nascimento && e.nascimento && l.nascimento !== e.nascimento) avisos.push(`${e.nome}: nascimento na planilha é ${br(l.nascimento)}, aqui está ${br(e.nascimento)}. Mantive o daqui.`)
      if (l.admissao && e.admissao && l.admissao !== e.admissao) avisos.push(`${e.nome}: admissão na planilha é ${br(l.admissao)}, aqui está ${br(e.admissao)}. Mantive a daqui.`)
      continue
    }
    const userId = conta(l.nome)
    if (userId) usados.add(userId)
    const [n] = await db.insert(mktColaboradores).values({ ...l, apelido: nomeCurto(l.nome), userId }).returning({ id: mktColaboradores.id })
    tocados.add(n.id)
    novos++
  }
  const ano = hojeBr().getUTCFullYear()
  await garantirAno(ano)
  await garantirAno(ano + 1)
  const fora = existentes.filter((e) => e.ativo && !tocados.has(e.id)).map((e) => e.nome)
  return { novos, atualizados, total: unicas.size, avisos, fora }
}

export async function apagarVarias(ids: number[], situacao: 'anotada' | 'descartada') {
  if (ids.length) await db.update(mktDatas).set({ situacao }).where(and(inArray(mktDatas.id, ids), isNull(mktDatas.recadoId)))
}

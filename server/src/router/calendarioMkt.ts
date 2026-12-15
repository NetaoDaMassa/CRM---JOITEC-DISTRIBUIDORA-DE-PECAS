import { z } from 'zod'
import { TRPCError } from '@trpc/server'
import { and, asc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { router, adminProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { empresas, mktColaboradores, mktDatas, notifications, permissoesAdmin, users } from '../db/schema.js'
import { agoraSqlite, hojeBrString } from '../lib/dataBr.js'
import { feriadosDoAno } from '../lib/calendarioMktDatas.js'
import { apagarVarias, colaboradorDoUsuario, diaDoRecado, garantirAno, importarColaboradores, lerAlvo, lerPlanilha, nomeBonito, nomeCurto, normNome, prazos, refazerColaborador } from '../lib/calendarioMkt.js'

// Marketing (módulo inteiro) ou só as Datas do ano (RH).
export const FEATURES_DATAS = ['marketing', 'datas_do_ano']
const proc = adminProcedure.use(async ({ ctx, next }) => {
  if (ctx.user.superAdmin) return next({ ctx })
  for (const f of FEATURES_DATAS) if (await temFeature(ctx.user.id, f)) return next({ ctx })
  throw new TRPCError({ code: 'FORBIDDEN', message: 'Acesso restrito a esse setor' })
})
// Aba Colaboradores (nascimento com ano, admissão, importar planilha): é do
// RH (João, 2026-12-15) — direção ou quem tem a permissão "Datas do ano".
// Quem só tem "Marketing" não vê.
const podeColaboradores = async (u: { id: number; superAdmin?: boolean | null }) => !!u.superAdmin || (await temFeature(u.id, 'datas_do_ano'))
const procRh = adminProcedure.use(async ({ ctx, next }) => {
  if (await podeColaboradores(ctx.user)) return next({ ctx })
  throw new TRPCError({ code: 'FORBIDDEN', message: 'A lista de colaboradores é só do RH e da direção.' })
})
const dataStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const imagem = z.object({ path: z.string().regex(/^\/uploads\/recado-[0-9a-f-]{36}\.(jpg|png|webp|gif)$/), nome: z.string().max(200) })
const alvo = z.union([z.object({ tipo: z.literal('todas') }), z.object({ tipo: z.literal('empresas'), ids: z.array(z.number()).min(1) })])

async function nomeDe(id: number) {
  return (await db.query.users.findFirst({ where: eq(users.id, id), columns: { name: true } }))?.name ?? ''
}
// Programar as datas é função do marketing e do RH (João, 2026-12-15): quem
// tem acesso às Datas do ano vê e mexe em todas, como a direção. Só a lista
// de colaboradores (nascimento com ano) continua só da direção.
async function dataComAcesso(_user: { superAdmin?: boolean | null }, id: number) {
  const d = await db.query.mktDatas.findFirst({ where: eq(mktDatas.id, id) })
  if (!d) throw new TRPCError({ code: 'NOT_FOUND', message: 'Data não encontrada.' })
  return d
}
const lerImgs = (s: string): { path: string; nome: string }[] => { try { return JSON.parse(s) } catch { return [] } }

export const calendarioMktRouter = router({
  listar: proc.input(z.object({ ano: z.number().int().min(2026).max(2040) })).query(async ({ ctx, input }) => {
    await garantirAno(input.ano)
    const rows = await db.select({ d: mktDatas, colab: mktColaboradores, resp: users.name }).from(mktDatas)
      .leftJoin(mktColaboradores, eq(mktColaboradores.id, mktDatas.colaboradorId))
      .leftJoin(users, eq(users.id, mktDatas.responsavelId))
      .where(and(gte(mktDatas.data, `${input.ano}-01-01`), lte(mktDatas.data, `${input.ano}-12-31`), or(isNull(mktDatas.colaboradorId), eq(mktColaboradores.ativo, true))))
      .orderBy(asc(mktDatas.data), asc(mktDatas.id))
    const hoje = hojeBrString()
    return {
      hoje,
      veColaboradores: await podeColaboradores(ctx.user),
      feriados: feriadosDoAno(input.ano),
      // A equipe não recebe ano de nascimento de ninguém, só o dia da festa.
      itens: rows.map(({ d, colab, resp }) => ({ ...d, imagens: lerImgs(d.imagens), alvo: lerAlvo(d.alvo), avisos: undefined, responsavel: resp, cargo: colab?.cargo ?? '', empresa: colab?.empresa ?? '', ...prazos(d) })),
    }
  }),

  opcoes: proc.query(async () => {
    const perm = (await db.select({ id: permissoesAdmin.userId }).from(permissoesAdmin).where(inArray(permissoesAdmin.feature, FEATURES_DATAS))).map((x) => x.id)
    const equipe = await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.isActive, true), or(eq(users.superAdmin, true), perm.length ? inArray(users.id, perm) : undefined))).orderBy(asc(users.name))
    return { equipe, empresas: await db.select({ id: empresas.id, nome: empresas.nome }).from(empresas).orderBy(asc(empresas.nome)) }
  }),

  // Direção, marketing ou RH programam (uma ou várias de uma vez).
  programar: proc.input(z.object({ ids: z.array(z.number()).min(1).max(400), responsavelId: z.number().nullable(), antecedencia: z.number().int().min(2).max(120).optional(), noCrm: z.boolean().optional(), nosGrupos: z.boolean().optional(), nasRedes: z.boolean().optional() })).mutation(async ({ ctx, input }) => {
    const { ids, ...resto } = input
    await db.update(mktDatas).set({ ...resto, situacao: 'programada', avisos: '' }).where(and(inArray(mktDatas.id, ids), isNull(mktDatas.recadoId)))
    if (input.responsavelId && input.responsavelId !== ctx.user.id) await db.insert(notifications).values({ vendedorId: input.responsavelId, type: 'marketing_data', title: '📅 Datas novas pra você', message: ids.length === 1 ? 'Uma data nova foi programada no calendário do marketing.' : `${ids.length} datas novas foram programadas no calendário do marketing.` })
    return { ok: true }
  }),
  voltar: proc.input(z.object({ ids: z.array(z.number()).max(400), situacao: z.enum(['anotada', 'descartada']) })).mutation(async ({ input }) => { await apagarVarias(input.ids, input.situacao); return { ok: true } }),

  criar: proc.input(z.object({ titulo: z.string().trim().min(2).max(120), data: dataStr, tipo: z.enum(['comemorativa', 'funcao', 'outra']), publico: z.string().max(200).optional(), obs: z.string().max(1000).optional() })).mutation(async ({ input }) => {
    // Sempre nasce anotada; depois alguém programa.
    const [n] = await db.insert(mktDatas).values({ ...input, recadoData: diaDoRecado(input.tipo, input.data), antecedencia: 15, recadoTitulo: input.titulo }).returning({ id: mktDatas.id })
    return n
  }),

  salvar: proc.input(z.object({
    id: z.number(), titulo: z.string().trim().min(2).max(120).optional(), data: dataStr.optional(), recadoData: dataStr.optional(), obs: z.string().max(1000).optional(), publico: z.string().max(200).optional(),
    recadoTitulo: z.string().trim().min(1).max(120).optional(), recadoTexto: z.string().max(5000).optional(), legenda: z.string().max(5000).optional(), imagens: z.array(imagem).max(10).optional(),
    responsavelId: z.number().nullable().optional(), antecedencia: z.number().int().min(2).max(120).optional(), noCrm: z.boolean().optional(), nosGrupos: z.boolean().optional(), nasRedes: z.boolean().optional(), alvo: alvo.optional(),
  })).mutation(async ({ ctx, input }) => {
    const d = await dataComAcesso(ctx.user, input.id)
    const { id, imagens, alvo: a, ...r } = input
    if (d.colaboradorId) { delete r.data; delete r.titulo }
    const set: Partial<typeof mktDatas.$inferInsert> = { ...r }
    if (r.data && r.data !== d.data && (!r.recadoData || r.recadoData === d.recadoData)) set.recadoData = diaDoRecado(d.tipo, r.data)
    if (a) set.alvo = JSON.stringify(a)
    if (imagens) {
      set.imagens = JSON.stringify(imagens)
      // Subiu a foto = arte pronta; tirou todas = volta a faltar.
      if (imagens.length && !d.arteEm) { set.arteEm = agoraSqlite(); set.artePor = await nomeDe(ctx.user.id) }
      if (!imagens.length) { set.arteEm = null; set.artePor = null }
    }
    if (Object.keys(set).length) await db.update(mktDatas).set(set).where(eq(mktDatas.id, id))
    return { ok: true }
  }),

  // Várias fotos de uma vez, cada uma na sua data.
  fotos: proc.input(z.object({ itens: z.array(z.object({ id: z.number(), imagem })).min(1).max(200) })).mutation(async ({ ctx, input }) => {
    const nome = await nomeDe(ctx.user.id)
    for (const x of input.itens) {
      const d = await dataComAcesso(ctx.user, x.id)
      await db.update(mktDatas).set({ imagens: JSON.stringify([...lerImgs(d.imagens), x.imagem].slice(0, 10)), arteEm: d.arteEm ?? agoraSqlite(), artePor: d.artePor ?? nome }).where(eq(mktDatas.id, d.id))
    }
    return { ok: true }
  }),

  marcar: proc.input(z.object({ id: z.number(), oque: z.enum(['arte', 'grupos', 'redes']), feito: z.boolean() })).mutation(async ({ ctx, input }) => {
    const d = await dataComAcesso(ctx.user, input.id)
    const em = input.feito ? agoraSqlite() : null
    const por = input.feito ? await nomeDe(ctx.user.id) : null
    await db.update(mktDatas).set(input.oque === 'arte' ? { arteEm: em, artePor: por } : input.oque === 'grupos' ? { gruposEm: em, gruposPor: por } : { redesEm: em, redesPor: por }).where(eq(mktDatas.id, d.id))
    return { ok: true }
  }),

  // ── Colaboradores (RH e direção: tem data de nascimento completa) ──
  colaboradores: procRh.query(async () => {
    const lista = await db.select({ c: mktColaboradores, conta: users.name, contaAtiva: users.isActive }).from(mktColaboradores).leftJoin(users, eq(users.id, mktColaboradores.userId)).orderBy(asc(mktColaboradores.nome))
    const ligados = new Set(lista.map((l) => l.c.userId))
    const nomes = lista.map((l) => normNome(l.c.nome).split(' '))
    const contas = await db.select({ id: users.id, name: users.name, empresa: empresas.nome }).from(users).innerJoin(empresas, eq(empresas.id, users.empresaId)).where(eq(users.isActive, true)).orderBy(asc(users.name))
    return {
      lista: lista.map((l) => ({ ...l.c, conta: l.conta, contaAtiva: l.contaAtiva })),
      // Contas do CRM que ninguém ligou a um colaborador; parecido = talvez já esteja na lista.
      semDados: contas.filter((u) => !ligados.has(u.id)).map((u) => ({ ...u, parecidos: lista.filter((l, i) => !l.c.userId && nomes[i].some((n) => n.length > 3 && normNome(u.name).split(' ')[0].slice(0, 5) === n.slice(0, 5))).map((l) => ({ id: l.c.id, nome: l.c.nome })) })),
    }
  }),
  salvarColaborador: procRh.input(z.object({ id: z.number().optional(), nome: z.string().trim().min(2).max(120), apelido: z.string().trim().max(80).optional(), empresa: z.string().max(80).optional(), cargo: z.string().max(80).optional(), setor: z.string().max(80).optional(), nascimento: dataStr.nullable().optional(), admissao: dataStr.nullable().optional(), ativo: z.boolean().optional(), userId: z.number().nullable().optional() })).mutation(async ({ input }) => {
    const { id, ...r } = input
    if (id) {
      await db.update(mktColaboradores).set({ ...r, apelido: r.apelido || nomeCurto(r.nome) }).where(eq(mktColaboradores.id, id))
      await refazerColaborador(id)
      return { id }
    }
    if (r.userId) return { id: await colaboradorDoUsuario(r.userId, r.nome, r.nascimento ?? undefined, r.admissao ?? undefined) }
    const nome = nomeBonito(r.nome) || r.nome
    const [n] = await db.insert(mktColaboradores).values({ ...r, nome, apelido: r.apelido || nomeCurto(nome) }).returning({ id: mktColaboradores.id })
    await refazerColaborador(n.id)
    return n
  }),
  ligarConta: procRh.input(z.object({ id: z.number(), userId: z.number().nullable() })).mutation(async ({ input }) => { await db.update(mktColaboradores).set({ userId: input.userId }).where(eq(mktColaboradores.id, input.id)); return { ok: true } }),
  importar: procRh.input(z.object({ base64: z.string().max(4_000_000) })).mutation(async ({ input }) => {
    let rows: unknown[][]
    try {
      const wb = XLSX.read(Buffer.from(input.base64, 'base64'), { cellDates: true })
      rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, blankrows: false }) as unknown[][]
    } catch { throw new TRPCError({ code: 'BAD_REQUEST', message: 'Não consegui abrir o arquivo. Envie a planilha em Excel (.xlsx).' }) }
    const linhas = lerPlanilha(rows)
    if (!linhas.length) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Não achei colaboradores nessa planilha. Ela precisa das colunas Nome, Admissão e Data de Nascimento.' })
    return importarColaboradores(linhas)
  }),
})

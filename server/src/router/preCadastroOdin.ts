// Odin Compressores — pré-cadastro L00001… + situação do cadastro na proposta
// (João, 2026-12-03). Ver lib/preCadastroOdin.ts. O cadastro completo é feito
// na tela Cadastro de clientes (SAP) (cadastrosClientes, com propostaId) →
// SAP INATIVO → fila da Isa, igual às outras empresas (2026-12-04).
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { router, protectedProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { cadastrosClientesSap, empresas, preCadastrosOdin, propostas, sapListasPreco, sapPrazosPagamento } from '../db/schema.js'
import { buscarCep, buscarCnpj } from '../lib/brasilApi.js'
import { buscarInscricaoEstadual } from '../lib/inscricaoEstadual.js'
import { GRUPOS_TRIBUTARIOS, INDICADORES_CONSUMIDOR, INDICADORES_IE } from '../lib/sapCadastroCliente.js'
import { SLUG_ODIN, codigoSapDoDocumento, garantirCodigoL } from '../lib/preCadastroOdin.js'

const so = (s: string) => (s ?? '').replace(/\D/g, '')

// Igual ao router de propostas: qualquer usuário da Odin Compressores (vendedor
// só mexe nas propostas dele — ver proposta()). Antes exigia a chave
// propostas_odin e os vendedores de leads (Emily/Matheus/Rodrigo) não viam.
const proc = protectedProcedure.use(async ({ ctx, next }) => {
  const e = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId), columns: { slug: true } })
  if (e?.slug !== SLUG_ODIN) throw new TRPCError({ code: 'FORBIDDEN', message: 'Só para a Odin Compressores' })
  return next({ ctx })
})

async function proposta(id: number, empresaId: number, user: { id: number; role: string }) {
  const p = await db.query.propostas.findFirst({ where: and(eq(propostas.id, id), eq(propostas.empresaId, empresaId)) })
  if (!p) throw new TRPCError({ code: 'NOT_FOUND', message: 'Proposta não encontrada' })
  if (user.role !== 'admin' && p.vendedorId !== user.id && !(await temFeature(user.id, 'propostas_odin'))) throw new TRPCError({ code: 'FORBIDDEN', message: 'Proposta de outro vendedor' })
  return p
}

async function situacao(empresaId: number, documento: string | null) {
  if (!documento) return { codigoL: null, codigoSap: null, cadastro: null }
  const pre = await db.query.preCadastrosOdin.findFirst({ where: and(eq(preCadastrosOdin.empresaId, empresaId), eq(preCadastrosOdin.documento, documento)) })
  const cad = pre?.cadastroSapId ? await db.query.cadastrosClientesSap.findFirst({ where: eq(cadastrosClientesSap.id, pre.cadastroSapId) }) : null
  return {
    codigoL: pre?.codigo ?? null,
    codigoSap: cad?.cardCode ?? (await codigoSapDoDocumento(empresaId, documento)),
    cadastro: cad ? { id: cad.id, status: cad.status, cardCode: cad.cardCode, motivoDevolucao: cad.motivoDevolucao, clienteId: cad.clienteId } : null,
  }
}

export const preCadastroOdinRouter = router({
  // Código L / C de cada CNPJ das propostas (selo no card).
  codigos: proc.query(async ({ ctx }) => {
    const ls = await db.select({ documento: preCadastrosOdin.documento, codigo: preCadastrosOdin.codigo, cadastroSapId: preCadastrosOdin.cadastroSapId }).from(preCadastrosOdin).where(eq(preCadastrosOdin.empresaId, ctx.empresaId))
    const cads = await db.select({ id: cadastrosClientesSap.id, status: cadastrosClientesSap.status, cardCode: cadastrosClientesSap.cardCode }).from(cadastrosClientesSap).where(eq(cadastrosClientesSap.empresaId, ctx.empresaId))
    const porId = new Map(cads.map((c) => [c.id, c]))
    return ls.map((l) => {
      const c = l.cadastroSapId ? porId.get(l.cadastroSapId) : undefined
      return { documento: l.documento, codigo: l.codigo, cadastroStatus: c?.status ?? null, cardCode: c?.cardCode ?? null }
    })
  }),

  // Abre o "Completar cadastro": dados da proposta + Receita + listas.
  doProposta: proc.input(z.object({ propostaId: z.number().int() })).query(async ({ ctx, input }) => {
    const p = await proposta(input.propostaId, ctx.empresaId, ctx.user)
    const doc = so(p.cnpj ?? '')
    if (doc && p.cnpj && !p.cnpj.startsWith('RUC')) await garantirCodigoL({ empresaId: ctx.empresaId, documento: doc, nome: p.clienteNome, vendedorId: p.vendedorId, criadoPorId: ctx.user.id, propostaId: p.id })
    const [sit, receita, ie, prazos, listas] = await Promise.all([
      situacao(ctx.empresaId, doc || null),
      doc.length === 14 ? buscarCnpj(doc).catch(() => null) : null,
      doc.length === 14 ? buscarInscricaoEstadual(doc).catch(() => null) : null,
      db.select().from(sapPrazosPagamento),
      db.select().from(sapListasPreco),
    ])
    const fone = so(p.clienteWhatsapp ?? '').replace(/^55(?=\d{10,11}$)/, '')
    return {
      ...sit,
      proposta: { id: p.id, stage: p.stage, clienteNome: p.clienteNome },
      sugestao: {
        pessoa: doc.length === 11 ? 'fisica' : 'juridica',
        nome: receita?.razaoSocial || p.clienteNome,
        fantasia: receita?.nomeFantasia ?? '',
        documento: doc,
        ie: ie?.sugerida ?? '',
        dddCelular: fone.length >= 10 ? fone.slice(0, 2) : '',
        celular: fone.length >= 10 ? fone.slice(2) : fone,
        email: receita?.email ?? '',
        cobranca: { cep: so(receita?.cep ?? ''), rua: receita?.logradouro ?? '', numero: receita?.numero ?? '', complemento: receita?.complemento ?? '', bairro: receita?.bairro ?? '', cidade: receita?.municipio ?? '', uf: receita?.uf ?? '' },
      },
      opcoes: {
        gruposTributarios: GRUPOS_TRIBUTARIOS,
        indicadoresIE: INDICADORES_IE,
        indicadoresConsumidor: INDICADORES_CONSUMIDOR,
        prazos: prazos.sort((a, b) => (a.codigo === -1 ? -1 : b.codigo === -1 ? 1 : a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))).map((x) => ({ v: x.codigo, l: x.nome })),
        listas: listas.sort((a, b) => a.numero - b.numero).map((x) => ({ v: x.numero, l: x.nome })),
      },
    }
  }),

  buscarCep: proc.input(z.object({ cep: z.string() })).query(({ input }) => buscarCep(input.cep)),
  // O envio (SAP inativo → Isa) é feito na tela Cadastro de clientes (SAP)
  // — cadastrosClientes.salvar/enviar com propostaId (João, 2026-12-04).
})

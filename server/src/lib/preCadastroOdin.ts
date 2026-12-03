// Pré-cadastro da Odin Compressores (João, 2026-12-03): o time de leads não
// cria mais Lead no Portal One. Toda proposta ganha um código L00001… preso ao
// CNPJ/CPF do cliente. Um CNPJ = um código: se outro vendedor tentar abrir
// proposta pro mesmo CNPJ, trava e diz de quem é. No Fechado, o cadastro é
// completado e vai pro SAP inativo → aprovação da Isa.
import { and, eq, isNull, sql } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { db } from '../db/client.js'
import { clientes, preCadastrosOdin, users } from '../db/schema.js'

export const SLUG_ODIN = 'odin-compressores'

async function nomeDe(userId: number | null): Promise<string> {
  if (!userId) return 'outro vendedor'
  const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { name: true } })
  return u?.name ?? 'outro vendedor'
}

// Trava antes de criar a proposta: CNPJ já tem código L com OUTRO vendedor.
// O mesmo vendedor pode abrir quantas propostas quiser pro cliente dele.
export async function conferirPreCadastro(empresaId: number, documento: string, vendedorId: number | null): Promise<void> {
  if (!documento) return
  const ja = await db.query.preCadastrosOdin.findFirst({ where: and(eq(preCadastrosOdin.empresaId, empresaId), eq(preCadastrosOdin.documento, documento)) })
  if (ja && ja.vendedorId && vendedorId && ja.vendedorId !== vendedorId) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: `Esse CNPJ/CPF já tem pré-cadastro ${ja.codigo} (${ja.nome}) com ${await nomeDe(ja.vendedorId)}. Não dá pra cadastrar de novo — fale com o gestor se o cliente precisa mudar de vendedor.`,
    })
  }
}

// Cliente que já tem código do SAP (C…) na Odin Compressores não precisa de L.
export async function codigoSapDoDocumento(empresaId: number, documento: string): Promise<string | null> {
  if (!documento) return null
  const doc = documento.length === 11 ? eq(clientes.cpf, documento) : eq(clientes.cnpj, documento)
  const c = await db.query.clientes.findFirst({ where: and(eq(clientes.empresaId, empresaId), doc, isNull(clientes.deletedAt)), columns: { codigo: true } })
  return c && /^C\d{4,}$/i.test(c.codigo) ? c.codigo.toUpperCase() : null
}

// Dá (ou reaproveita) o código L do CNPJ. Devolve null se o cliente já é do SAP.
export async function garantirCodigoL(p: { empresaId: number; documento: string; nome: string; vendedorId: number | null; criadoPorId: number; propostaId?: number | null; leadId?: number | null }): Promise<string | null> {
  if (!p.documento) return null
  const ja = await db.query.preCadastrosOdin.findFirst({ where: and(eq(preCadastrosOdin.empresaId, p.empresaId), eq(preCadastrosOdin.documento, p.documento)) })
  if (ja) return ja.codigo
  if (await codigoSapDoDocumento(p.empresaId, p.documento)) return null
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const [{ maior }] = await db
      .select({ maior: sql<number>`coalesce(max(cast(substr(${preCadastrosOdin.codigo}, 2) as integer)), 0)` })
      .from(preCadastrosOdin)
      .where(eq(preCadastrosOdin.empresaId, p.empresaId))
    const codigo = `L${String(Number(maior) + 1).padStart(5, '0')}`
    try {
      await db.insert(preCadastrosOdin).values({
        empresaId: p.empresaId,
        codigo,
        documento: p.documento,
        nome: p.nome.trim().toUpperCase(),
        propostaId: p.propostaId ?? null,
        leadId: p.leadId ?? null,
        vendedorId: p.vendedorId,
        criadoPorId: p.criadoPorId,
      })
      return codigo
    } catch (e) {
      // Corrida no número (ou no CNPJ): tenta de novo / devolve o que ganhou.
      const outro = await db.query.preCadastrosOdin.findFirst({ where: and(eq(preCadastrosOdin.empresaId, p.empresaId), eq(preCadastrosOdin.documento, p.documento)) })
      if (outro) return outro.codigo
      if (tentativa === 2) throw e
    }
  }
  return null
}

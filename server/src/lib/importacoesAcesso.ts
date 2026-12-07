import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client.js'
import { notifications, permissoesAdmin, users } from '../db/schema.js'
import { getConfigTexto } from './configuracoes.js'
import { CREDITOS_PADRAO, PREFIXO_PADRAO, type Creditos } from './importacoesRegras.js'

// Importações 2.0 — quem pode o quê. Setor único do grupo (sem escopo de
// empresa ativa), igual a Compras: só Compras e diretoria (João, 2026-12-07).
//   importacoes          → opera: cria, edita, lança itens/pagamentos/custos/documentos
//   importacoes_aprovar  → dono: aprova ou pede ajuste (e vê tudo)
export const FEATURES_IMPORTACOES = ['importacoes', 'importacoes_aprovar'] as const

export type AcessoImportacoes = { userId: number; superAdmin: boolean; operar: boolean; aprovar: boolean; ver: boolean }

export async function acessoImportacoes(user: { id: number; superAdmin?: boolean | null }): Promise<AcessoImportacoes> {
  if (user.superAdmin) return { userId: user.id, superAdmin: true, operar: true, aprovar: true, ver: true }
  const rows = await db
    .select({ feature: permissoesAdmin.feature })
    .from(permissoesAdmin)
    .where(and(eq(permissoesAdmin.userId, user.id), inArray(permissoesAdmin.feature, [...FEATURES_IMPORTACOES])))
  const f = new Set(rows.map((r) => r.feature))
  const operar = f.has('importacoes')
  const aprovar = f.has('importacoes_aprovar')
  return { userId: user.id, superAdmin: false, operar, aprovar, ver: operar || aprovar }
}

export async function usuariosImportacoes(feature: (typeof FEATURES_IMPORTACOES)[number] | 'todos'): Promise<number[]> {
  const feats = feature === 'todos' ? [...FEATURES_IMPORTACOES] : [feature]
  const rows = await db
    .select({ id: users.id })
    .from(permissoesAdmin)
    .innerJoin(users, eq(users.id, permissoesAdmin.userId))
    .where(and(inArray(permissoesAdmin.feature, feats), eq(users.isActive, true)))
  return [...new Set(rows.map((r) => r.id))]
}

export async function notificarImportacoes(userIds: (number | null | undefined)[], titulo: string, mensagem: string, exceto?: number) {
  const ids = [...new Set(userIds.filter((u): u is number => !!u && u !== exceto))]
  if (!ids.length) return
  await db.insert(notifications).values(ids.map((vendedorId) => ({ vendedorId, type: 'importacoes', title: titulo, message: mensagem.slice(0, 600) })))
}

// Configuração (tabela configuracoes): prefixo do código e impostos que
// viram crédito, por empresa. Padrão: todas creditam IPI/PIS/COFINS/ICMS.
export async function prefixoDaEmpresa(slug: string | null): Promise<string> {
  const k = slug ?? 'varias'
  return ((await getConfigTexto(`importacoes_prefixo_${k}`)) || PREFIXO_PADRAO[k] || k.slice(0, 4).toUpperCase()).toUpperCase()
}

export async function creditosDaEmpresa(slug: string | null): Promise<Creditos> {
  const bruto = await getConfigTexto(`importacoes_creditos_${slug ?? 'varias'}`)
  if (!bruto) return CREDITOS_PADRAO
  try {
    return { ...CREDITOS_PADRAO, ...(JSON.parse(bruto) as Partial<Creditos>) }
  } catch {
    return CREDITOS_PADRAO
  }
}

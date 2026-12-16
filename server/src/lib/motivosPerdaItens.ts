// Catálogo do SAP pro item do motivo de perda (Falta de peça / Prazo).
// Usado pela busca da tela e pela conferência do "Não compramos" (João,
// 2026-12-16): "NÃO COMPRAMOS: cilindros" passava, mas cilindro existe no
// SAP — se o que foi escrito acha item no catálogo, tem que escolher da lista.
import { and, eq, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { sapCatalogoItens } from '../db/schema.js'
import { itensDoMotivo, PREFIXO_NAO_COMPRAMOS } from './motivosPerda.js'

export async function buscarItensCatalogo(texto: string, limite = 20) {
  const palavras = texto.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)
  const conds = palavras.map((p) => {
    const like = `%${p.replace(/[%_]/g, '')}%`
    return sql`(lower(${sapCatalogoItens.itemCodigo}) like ${like} or lower(coalesce(${sapCatalogoItens.codigoAntigo}, '')) like ${like} or lower(${sapCatalogoItens.nome}) like ${like})`
  })
  const q = texto.toLowerCase()
  return db
    .select({
      codigo: sapCatalogoItens.itemCodigo,
      nome: sapCatalogoItens.nome,
      codigoAntigo: sapCatalogoItens.codigoAntigo,
      // Nomes qualificados à mão: as duas tabelas têm item_codigo.
      estoque: sql<number | null>`(select sum(coalesce(e.disponivel, e.quantidade)) from sap_estoque_itens e where e.item_codigo = sap_catalogo_itens.item_codigo)`,
    })
    .from(sapCatalogoItens)
    .where(and(eq(sapCatalogoItens.ativo, true), ...conds))
    .orderBy(
      sql`case when lower(${sapCatalogoItens.itemCodigo}) = ${q} or lower(coalesce(${sapCatalogoItens.codigoAntigo}, '')) = ${q} then 0 else 1 end`,
      sapCatalogoItens.nome
    )
    .limit(limite)
}

// Devolve erro se algum "NÃO COMPRAMOS: x" acha item no catálogo do SAP.
export async function erroNaoCompramosExisteNoSap(item: string | null | undefined): Promise<string | null> {
  for (const linha of itensDoMotivo(item)) {
    if (!linha.startsWith(PREFIXO_NAO_COMPRAMOS.trim())) continue
    const desc = linha.slice(PREFIXO_NAO_COMPRAMOS.trim().length).trim()
    const achados = await buscarItensCatalogo(desc, 3)
    if (achados.length) {
      return `"${desc}" existe no SAP (ex: ${achados[0].codigo} — ${achados[0].nome}). Escolha o item na lista em vez de "Não compramos".`
    }
  }
  return null
}

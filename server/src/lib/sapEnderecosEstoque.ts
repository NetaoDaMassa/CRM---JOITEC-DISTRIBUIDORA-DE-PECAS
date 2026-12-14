// Almoxarifado de peças (Joitec / Odin Tubos) puxado dos ENDEREÇOS do SAP
// (João, 2026-12-14): "PP01-01-01" = porta-pallet 01, posição 01, altura 01.
//
// O Service Layer não tem entidade de estoque por endereço; a leitura é a
// consulta salva `crm_estoque_endereco` (OIBQ × OBIN, só SELECT), criada
// pelo próprio CRM se não existir. Só os endereços PPnn-nn-nn entram (A01-27,
// SYSTEM-BIN etc. são prateleira/sem endereço e ficam de fora).
//
// Nos porta-pallets "PPnn" o SAP manda: cada rodada deixa as peças das vagas
// iguais ao SAP (entra, muda quantidade, sai), com histórico. Porta-pallet
// com outro código continua manual.
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client.js'
import { empresas, estoqueMovimentos, estoquePecas, estoquePortaPallets, estoqueVagas, sapCatalogoItens } from '../db/schema.js'
import { comSessaoSap, type SapSessao } from './sapServiceLayer.js'
import { filialDaEmpresa } from './sapEstoque.js'
import { setConfig } from './configuracoes.js'

const CONSULTA = 'crm_estoque_endereco'
const SQL = 'SELECT T0.ItemCode, T0.WhsCode, T1.BinCode, T0.OnHandQty FROM OIBQ T0 INNER JOIN OBIN T1 ON T0.BinAbs = T1.AbsEntry WHERE T0.OnHandQty > 0 AND T0.WhsCode = :whs'
const RE_PP = /-(PP\d+)-(\d+)-(\d+)$/
export const ehPortaPalletSap = (codigo: string) => /^PP\d+$/.test(codigo)

interface Linha { ItemCode: string; WhsCode: string; BinCode: string; OnHandQty: number }

async function garantirConsulta(sap: SapSessao) {
  try {
    await sap.get(`/SQLQueries('${CONSULTA}')`)
  } catch {
    await sap.escrever('POST', '/SQLQueries', { SqlCode: CONSULTA, SqlName: 'CRM - estoque por endereço (só leitura)', SqlText: SQL })
  }
}

export async function sincronizarEnderecosSap(empresaId: number): Promise<{ entraram: number; mudaram: number; sairam: number; portaPallets: number } | null> {
  const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, empresaId) })
  const filial = empresa ? filialDaEmpresa(empresa.slug) : null
  if (!empresa || filial == null || !['joitec', 'odin-tubos'].includes(empresa.slug)) return null

  const linhas = await comSessaoSap(async (sap) => {
    await garantirConsulta(sap)
    const deps = await sap.getTodos<{ WarehouseCode: string }>(`/Warehouses?$select=WarehouseCode&$filter=BusinessPlaceID eq ${filial} and EnableBinLocations eq 'tYES'`, 100)
    const todas: Linha[] = []
    for (const d of deps) todas.push(...(await sap.getTodos<Linha>(`/SQLQueries('${CONSULTA}')/List?whs='${d.WarehouseCode.replace(/'/g, "''")}'`, 500)))
    return todas
  })

  // item+endereço → quantidade (o mesmo item em 2 depósitos no mesmo PP soma).
  const sap = new Map<string, { rack: string; posicao: number; andar: number; item: string; qtd: number }>()
  for (const l of linhas) {
    const m = l.BinCode.match(RE_PP)
    if (!m) continue
    const [, rack, pos, alt] = m
    const k = `${rack}|${+pos}|${+alt}|${l.ItemCode}`
    const atual = sap.get(k)
    if (atual) atual.qtd += Number(l.OnHandQty)
    else sap.set(k, { rack, posicao: +pos, andar: +alt, item: l.ItemCode, qtd: Number(l.OnHandQty) })
  }

  // Porta-pallets e vagas: grade até a maior posição/altura que o SAP usa.
  const grade = new Map<string, { pos: number; alt: number }>()
  for (const s of sap.values()) {
    const g = grade.get(s.rack) ?? { pos: 0, alt: 0 }
    grade.set(s.rack, { pos: Math.max(g.pos, s.posicao), alt: Math.max(g.alt, s.andar) })
  }
  const racks = await db.query.estoquePortaPallets.findMany({ where: eq(estoquePortaPallets.empresaId, empresaId), with: { vagas: true } })
  for (const [codigo, g] of grade) {
    let r = racks.find((x) => x.codigo === codigo)
    if (!r) {
      const [novo] = await db.insert(estoquePortaPallets).values({ empresaId, codigo, andaresCount: g.alt, observacoes: 'Endereços do SAP' }).returning()
      r = { ...novo, vagas: [] }
      racks.push(r)
    } else if (r.andaresCount < g.alt) {
      await db.update(estoquePortaPallets).set({ andaresCount: g.alt }).where(eq(estoquePortaPallets.id, r.id))
    }
    const tem = new Set(r.vagas.map((v) => `${v.andar}|${v.posicao}`))
    const faltam: { portaPalletId: number; andar: number; posicao: number }[] = []
    for (let a = 1; a <= g.alt; a++) for (let p = 1; p <= g.pos; p++) if (!tem.has(`${a}|${p}`)) faltam.push({ portaPalletId: r.id, andar: a, posicao: p })
    for (let i = 0; i < faltam.length; i += 200) r.vagas.push(...(await db.insert(estoqueVagas).values(faltam.slice(i, i + 200)).returning()))
  }

  // Peças: deixa as vagas dos PPnn iguais ao SAP.
  const racksSap = racks.filter((r) => ehPortaPalletSap(r.codigo))
  const vagaDe = new Map<string, { id: number; texto: string }>()
  for (const r of racksSap) for (const v of r.vagas) vagaDe.set(`${r.codigo}|${v.posicao}|${v.andar}`, { id: v.id, texto: `${r.codigo}-${String(v.posicao).padStart(2, '0')}-${String(v.andar).padStart(2, '0')}` })
  const vagaIds = racksSap.flatMap((r) => r.vagas.map((v) => v.id))
  const atuais = vagaIds.length ? await db.query.estoquePecas.findMany({ where: and(eq(estoquePecas.empresaId, empresaId), inArray(estoquePecas.vagaId, vagaIds)) }) : []
  const textoDaVaga = new Map([...vagaDe.values()].map((v) => [v.id, v.texto]))

  const codigos = [...new Set([...sap.values()].map((s) => s.item))]
  const nomes = new Map<string, string>()
  for (let i = 0; i < codigos.length; i += 400) {
    for (const c of await db.query.sapCatalogoItens.findMany({ where: inArray(sapCatalogoItens.itemCodigo, codigos.slice(i, i + 400)), columns: { itemCodigo: true, nome: true } })) nomes.set(c.itemCodigo, c.nome)
  }

  let entraram = 0
  let mudaram = 0
  let sairam = 0
  const usados = new Set<number>()
  const mov = (numeroSerie: string, tipo: 'entrada' | 'saida', local: string, motivo: string) => db.insert(estoqueMovimentos).values({ empresaId, numeroSerie, tipo, local, motivo, userId: null })
  for (const s of sap.values()) {
    const vaga = vagaDe.get(`${s.rack}|${s.posicao}|${s.andar}`)
    if (!vaga) continue
    const p = atuais.find((x) => x.vagaId === vaga.id && x.itemCodigo === s.item && !usados.has(x.id))
    if (p) {
      usados.add(p.id)
      if (p.quantidade !== s.qtd) {
        await db.update(estoquePecas).set({ quantidade: s.qtd, updatedAt: new Date().toISOString().slice(0, 19).replace('T', ' ') }).where(eq(estoquePecas.id, p.id))
        mudaram++
      }
      continue
    }
    await db.insert(estoquePecas).values({ empresaId, vagaId: vaga.id, pallet: 1, itemCodigo: s.item, itemNome: nomes.get(s.item) ?? null, quantidade: s.qtd, observacoes: null, criadoPor: null })
    await mov(s.item, 'entrada', vaga.texto, `SAP: está neste endereço (${s.qtd} un.)`)
    entraram++
  }
  for (const p of atuais) {
    if (usados.has(p.id)) continue
    await db.delete(estoquePecas).where(eq(estoquePecas.id, p.id))
    await mov(p.itemCodigo, 'saida', textoDaVaga.get(p.vagaId) ?? '', 'SAP: não está mais neste endereço')
    sairam++
  }
  await setConfig(`sap_enderecos_atualizado_em_${empresaId}`, new Date().toISOString())
  return { entraram, mudaram, sairam, portaPallets: grade.size }
}

// Rodada agendada: todas as empresas com porta-pallet no SAP.
export async function sincronizarEnderecosTodas(): Promise<string[]> {
  const lista = await db.query.empresas.findMany({ where: inArray(empresas.slug, ['joitec', 'odin-tubos']), columns: { id: true, slug: true } })
  const out: string[] = []
  for (const e of lista) {
    const r = await sincronizarEnderecosSap(e.id)
    if (r && (r.entraram || r.mudaram || r.sairam)) out.push(`${e.slug}: +${r.entraram} ~${r.mudaram} -${r.sairam}`)
  }
  return out
}

import { and, eq, gt, inArray } from 'drizzle-orm'
import { db } from '../db/client.js'
import { cartaoGastos, empresas, permissoesAdmin, users } from '../db/schema.js'
import { getConfigTexto, setConfig } from './configuracoes.js'
import { hojeBrString } from './dataBr.js'

// Limite do cartão corporativo por pessoa + fechamento da fatura (João,
// 2026-12-07, a pedido da Jessica do financeiro): cada um vê quanto tem de
// limite e ele vai diminuindo conforme lança gasto NO CARTÃO (dinheiro não
// conta no limite, mas aparece no total de gastos). A fatura vence sempre dia
// 20 e o banco fecha entre os dias 05 e 09 (sem data fixa) — por isso a
// Jessica informa o dia em que fechou; até ela informar, o CRM usa o dia 07.
// Guardado em configuracoes (sem migração): 'cartao_limites' = {userId: valor}
// e 'cartao_fechamentos' = ['YYYY-MM-DD', ...].

const CHAVE_LIMITES = 'cartao_limites'
const CHAVE_FECHAMENTOS = 'cartao_fechamentos'
export const DIA_VENCIMENTO = 20
const DIA_FECHAMENTO_PADRAO = 7

async function lerJson<T>(chave: string, padrao: T): Promise<T> {
  try {
    const v = await getConfigTexto(chave)
    return v ? (JSON.parse(v) as T) : padrao
  } catch {
    return padrao
  }
}

export async function lerLimites(): Promise<Record<string, number>> {
  return lerJson<Record<string, number>>(CHAVE_LIMITES, {})
}

export async function salvarLimite(userId: number, limite: number | null) {
  const limites = await lerLimites()
  if (limite == null) delete limites[String(userId)]
  else limites[String(userId)] = limite
  await setConfig(CHAVE_LIMITES, JSON.stringify(limites))
}

export async function lerFechamentos(): Promise<string[]> {
  const l = await lerJson<string[]>(CHAVE_FECHAMENTOS, [])
  return l.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
}

export async function salvarFechamento(data: string) {
  // Um fechamento por mês: informar de novo no mesmo mês corrige a data.
  const l = new Set((await lerFechamentos()).filter((d) => d.slice(0, 7) !== data.slice(0, 7)))
  l.add(data)
  await setConfig(CHAVE_FECHAMENTOS, JSON.stringify([...l].sort().slice(-24)))
}

export async function removerFechamento(data: string) {
  const l = (await lerFechamentos()).filter((d) => d !== data)
  await setConfig(CHAVE_FECHAMENTOS, JSON.stringify(l))
}

function somarMes(ano: number, mes1: number, delta: number) {
  const d = new Date(Date.UTC(ano, mes1 - 1 + delta, 1))
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1 }
}
const iso = (ano: number, mes: number, dia: number) => `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`

// Fatura aberta agora: começa no dia seguinte ao último fechamento (o
// informado pela Jessica ou, sem informar no mês, o dia 07) e vai até o
// próximo fechamento. O vencimento é o dia 20 do mês em que ela fecha.
export function cicloAtual(fechamentos: string[], hoje = hojeBrString()) {
  const [a, m] = hoje.split('-').map(Number)
  const mesHoje = hoje.slice(0, 7)
  const anterior = somarMes(a, m, -1)
  const mesAnterior = iso(anterior.ano, anterior.mes, 1).slice(0, 7)
  const informadoMes = (mes: string) => fechamentos.find((f) => f.startsWith(mes))
  // Fechamento deste mês: o informado, ou o dia 07 (se ainda não informado).
  const fechEsteMes = informadoMes(mesHoje) ?? iso(a, m, DIA_FECHAMENTO_PADRAO)
  let ultimo: string, ultimoInformado: boolean, proximoMes: { ano: number; mes: number }
  if (fechEsteMes <= hoje) {
    ultimo = fechEsteMes
    ultimoInformado = !!informadoMes(mesHoje)
    proximoMes = somarMes(a, m, 1)
  } else {
    ultimo = informadoMes(mesAnterior) ?? iso(anterior.ano, anterior.mes, DIA_FECHAMENTO_PADRAO)
    ultimoInformado = !!informadoMes(mesAnterior)
    proximoMes = { ano: a, mes: m }
  }
  const proximoMesStr = iso(proximoMes.ano, proximoMes.mes, 1).slice(0, 7)
  const proximoInformado = informadoMes(proximoMesStr)
  const proximoFechamento = proximoInformado && proximoInformado > hoje ? proximoInformado : null
  return {
    // Gastos com data DEPOIS do último fechamento entram nesta fatura.
    ultimoFechamento: ultimo,
    ultimoInformado,
    // Previsão: entre 05 e 09 do mês do próximo fechamento (ou a data, se já informada).
    proximoFechamento,
    proximoFechamentoPrevisto: { de: iso(proximoMes.ano, proximoMes.mes, 5), ate: iso(proximoMes.ano, proximoMes.mes, 9) },
    vencimento: iso(proximoMes.ano, proximoMes.mes, DIA_VENCIMENTO),
    // Fatura que já fechou e ainda vai vencer (dia 20 do mês do último fechamento).
    vencimentoFaturaFechada: ultimo.slice(0, 8) + String(DIA_VENCIMENTO),
  }
}

export type SituacaoLimite = {
  userId: number
  nome: string
  empresaNome: string
  limite: number | null
  usadoCartao: number
  gastoDinheiro: number
  disponivel: number | null
  qtd: number
}

// Situação de cada pessoa na fatura aberta. Sem userIds = todo mundo que tem
// o Cartão de Crédito liberado, tem limite ou lançou algo nesta fatura.
export async function situacaoLimites(userIds?: number[]) {
  const [limites, fechamentos] = await Promise.all([lerLimites(), lerFechamentos()])
  const ciclo = cicloAtual(fechamentos)
  const gastos = await db
    .select({ vendedorId: cartaoGastos.vendedorId, valor: cartaoGastos.valor, forma: cartaoGastos.formaPagamento })
    .from(cartaoGastos)
    .where(and(gt(cartaoGastos.data, ciclo.ultimoFechamento), userIds ? inArray(cartaoGastos.vendedorId, userIds.concat(0)) : undefined))
  let ids = userIds
  if (!ids) {
    const comPermissao = await db
      .select({ userId: permissoesAdmin.userId })
      .from(permissoesAdmin)
      .where(eq(permissoesAdmin.feature, 'cartao_credito'))
    ids = [...new Set([...comPermissao.map((p) => p.userId), ...Object.keys(limites).map(Number), ...gastos.map((g) => g.vendedorId)])]
  }
  const pessoas = ids.length
    ? await db
        .select({ id: users.id, nome: users.name, ativo: users.isActive, empresaNome: empresas.nome })
        .from(users)
        .innerJoin(empresas, eq(empresas.id, users.empresaId))
        .where(inArray(users.id, ids))
    : []
  const lista: SituacaoLimite[] = pessoas
    .filter((p) => p.ativo || limites[String(p.id)] != null || gastos.some((g) => g.vendedorId === p.id))
    .map((p) => {
      const meus = gastos.filter((g) => g.vendedorId === p.id)
      const usadoCartao = meus.filter((g) => g.forma !== 'dinheiro').reduce((s, g) => s + g.valor, 0)
      const gastoDinheiro = meus.filter((g) => g.forma === 'dinheiro').reduce((s, g) => s + g.valor, 0)
      const limite = limites[String(p.id)] ?? null
      return { userId: p.id, nome: p.nome, empresaNome: p.empresaNome, limite, usadoCartao, gastoDinheiro, disponivel: limite == null ? null : limite - usadoCartao, qtd: meus.length }
    })
    .sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'))
  return { ciclo, fechamentos, lista }
}

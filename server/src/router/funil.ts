import { avisarVendedorPix, exigirComprovanteNoFechamento, gravarComprovanteDoFechamento } from '../lib/adiantamentoPix.js'
import { pixDasVendas } from '../lib/adiantamentoPix.js'
import { chegadasNaCarteira } from '../lib/chegouNaCarteira.js'
import { ehClienteBalcao } from '../lib/consumidorFinalBalcao.js'
import { z } from 'zod'
import { CATEGORIAS_PERDA, erroMotivoPerda } from '../lib/motivosPerda.js'
import { erroNaoCompramosExisteNoSap } from '../lib/motivosPerdaItens.js'
import { motivoPerdaJaRegistrado, motivoPerdaMudou, MSG_MOTIVO_TRAVADO, auditarTrocaMotivo } from '../lib/motivosPerdaTrava.js'
import { and, eq, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm'
import { router, protectedProcedure, adminProcedure, adminOrFeatureProcedure, featureProcedure, temFeature } from './_base.js'
import { db } from '../db/client.js'
import { funilMensal, clientes, registroContato, pabxLigacoesProcessadas, itensPedido, vendas, solicitacoesCarteira, clienteVinculos, compromissos, empresas, caixaMovimentacoes, ordens, users, cadastrosClientesSap } from '../db/schema.js'
import { mesReferenciaAtual, diasDesde, agoraSqlite, hojeBrString, dataFechamentoDoCard } from '../lib/dataBr.js'
import { registrarAuditoria } from '../lib/auditoria.js'
import { executarResetMensal } from '../lib/resetMensal.js'
import { listarClientesParados, voltarClienteParadoParaCarteira } from '../lib/clientesParados.js'
import { coberturaContatosVendedor, coberturaContatosEmpresa } from '../lib/coberturaContatos.js'
import { painelDoDia } from '../lib/painelDoDia.js'
import { validarClienteFaturamento } from './vinculos.js'
import { SLUG_VENDA_RAPIDA, exigeNumeroPedido } from './vendas.js'
import { criarOrdemPecaSeOdinCompressores } from '../lib/vendaParaOrdemPeca.js'
import { registrarHistoricoOrdem } from '../lib/ordensGates.js'
import { vendaJaVeioDoSap } from '../lib/sapVendasAuto.js'
import { limiteDaFoto, SLUGS_EMPRESAS_SAP } from '../lib/sapLimiteCredito.js'

// Etapas pra onde dá pra reabrir/reenviar um pedido cancelado a partir de
// "Fechado" — mesma lista de ETAPAS_ABERTAS_SUGESTAO do front (reset
// mensal) mais "Perdido" (o destino mais comum, mas não o único: às vezes o
// vendedor quer só voltar a negociar, não desistir do cliente).
const ETAPAS_CANCELAMENTO = ['novo', 'abordagem', 'interessado', 'negociacao', 'sem_contato', 'perdido'] as const

const ETAPA_VALUES = [
  'novo',
  'abordagem',
  'interessado',
  'negociacao',
  'fechado',
  'faturamento',
  'perdido',
  'sem_contato',
  'consumidor_final',
  // Etapa simples, exclusiva da Compretec Loja Física — diferente de
  // 'consumidor_final' (que exige empresaRepasse), essa não pede nenhum
  // campo extra pra mover o card pra cá.
  'consumidor_final_loja',
  // Estacionamento exclusivo da Odin Tubos e Conexões — ver comentário em
  // schema.ts (funilMensal.etapa).
  'outras_linhas_ppr_verde',
] as const

// Compartilhado entre `meuFunil` (vendedor vendo o próprio funil),
// `funilPorVendedor` (admin vendo o funil de qualquer vendedor específico) e
// `funilFaturamentoGeral` (visão da empresa toda, só Fechado/Faturamento) —
// mesmo formato de card pros três casos, só muda o filtro de quais cards
// entram.
async function buscarFunilComFiltro(filtroFunil: SQL, ctxUserId: number, ctxIsAdmin: boolean, mesReferencia?: string) {
  const mes = mesReferencia ?? mesReferenciaAtual()
  const empresasSap = new Set(
    (await db.query.empresas.findMany({ where: inArray(empresas.slug, SLUGS_EMPRESAS_SAP), columns: { id: true } })).map((e) => e.id)
  )

  const funis = await db.query.funilMensal.findMany({
    // Cliente excluído (lixeira) não aparece no Kanban — a exclusão só marca
    // clientes.deletedAt e deixa o card do mês; sem isso o card ficava
    // "fantasma" e qualquer ação nele dava "Cliente não encontrado".
    where: and(
      filtroFunil,
      eq(funilMensal.mesReferencia, mes),
      isNull(funilMensal.deletedAt),
      sql`${funilMensal.clienteId} NOT IN (SELECT id FROM clientes WHERE deleted_at IS NOT NULL)`
    ),
    with: {
      cliente: {
        columns: {
          id: true,
          razaoSocial: true,
          telefoneWhatsapp: true,
          email: true,
          nomeContato: true,
          statusFiscal: true,
          observacoes: true,
          cnpj: true,
          cpf: true,
          codigo: true,
          empresaId: true,
          inscricaoEstadual: true,
          estado: true,
          cidade: true,
          versao: true,
          origemMarketing: true,
          origemMarketingTipo: true,
          cadastroRapido: true,
          importadoRecentemente: true,
          novoDoSapEm: true,
          classificacaoComercial: true,
        },
        with: {
          telefonesExtras: { orderBy: (t, { asc }) => [asc(t.id)] },
          emailsExtras: { orderBy: (e, { asc }) => [asc(e.id)] },
        },
      },
      vendas: {
        where: isNull(vendas.deletedAt),
        orderBy: (v, { desc }) => [desc(v.dataFechamento)],
      },
    },
  })

  const funilIds = funis.map((f) => f.id)
  // Adiantamento PIX: situação do comprovante de cada venda à vista/entrada.
  const pixPorVenda = await pixDasVendas(funis.flatMap((f) => f.vendas))
  // Selo do cadastro feito pelo CRM (João, 2026-12-03): aguardando a Isa,
  // devolvido, ou "Cadastrado pelo CRM" por 30 dias depois de aprovado.
  const cadastroCrmPorCliente = new Map<number, { status: 'aguardando' | 'devolvido' | 'aprovado'; em: string }>()
  {
    const ids = [...new Set(funis.map((f) => f.cliente.id))]
    const limite = new Date(Date.now() - 30 * 86400_000).toISOString().replace('T', ' ').slice(0, 19)
    for (let i = 0; i < ids.length; i += 500) {
      const ls = await db
        .select({ clienteId: cadastrosClientesSap.clienteId, status: cadastrosClientesSap.status, aprovadoEm: cadastrosClientesSap.aprovadoEm, enviadoEm: cadastrosClientesSap.enviadoEm, updatedAt: cadastrosClientesSap.updatedAt })
        .from(cadastrosClientesSap)
        .where(and(inArray(cadastrosClientesSap.clienteId, ids.slice(i, i + 500)), inArray(cadastrosClientesSap.status, ['aguardando', 'devolvido', 'aprovado'])))
      for (const l of ls) {
        if (!l.clienteId) continue
        const atual = cadastroCrmPorCliente.get(l.clienteId)
        const em = (l.status === 'aprovado' ? l.aprovadoEm : l.status === 'aguardando' ? l.enviadoEm : l.updatedAt) ?? l.updatedAt
        if (l.status === 'aprovado' && em < limite) continue
        if (!atual || l.status !== 'aprovado' || atual.status === 'aprovado') cadastroCrmPorCliente.set(l.clienteId, { status: l.status as 'aguardando' | 'devolvido' | 'aprovado', em })
      }
    }
  }
  // PIX que ficou sem comprovante no card do MÊS PASSADO: na virada do mês o
  // cliente ganha card novo e a venda (e o campo de anexar) ficava presa no
  // card antigo, que o Kanban não mostra mais. Caso AARCAMPTEC (Sarah),
  // pedido 9955 de 26/11 → card de dezembro sem o campo (João, 2026-12-01).
  const pixAnteriorPorCliente = new Map<number, { venda: (typeof vendasAnteriores)[number]; pix: NonNullable<ReturnType<typeof pixPorVenda.get>> }[]>()
  const clienteIdsCards = [...new Set(funis.map((f) => f.clienteId))]
  const vendasAnteriores = clienteIdsCards.length
    ? await db
        .select()
        .from(vendas)
        .innerJoin(funilMensal, eq(funilMensal.id, vendas.funilMensalId))
        .where(and(inArray(vendas.clienteId, clienteIdsCards), isNull(vendas.deletedAt), sql`${funilMensal.mesReferencia} < ${mes}`))
        .then((r) => r.map((x) => x.vendas))
    : []
  if (vendasAnteriores.length) {
    const pixAnt = await pixDasVendas(vendasAnteriores)
    for (const v of vendasAnteriores) {
      const p = pixAnt.get(v.id)
      if (!p || p.status !== 'aguardando') continue
      const l = pixAnteriorPorCliente.get(v.clienteId) ?? []
      l.push({ venda: v, pix: p })
      pixAnteriorPorCliente.set(v.clienteId, l)
    }
  }
  // Etiqueta "chegou na carteira" (transferido / novo / cadastro aprovado).
  const chegadas = await chegadasNaCarteira(funis.map((f) => ({ clienteId: f.clienteId, vendedorId: f.vendedorId })))
  const contatos = funilIds.length
    ? await db.query.registroContato.findMany({
        where: and(inArray(registroContato.funilMensalId, funilIds), isNull(registroContato.deletedAt)),
        orderBy: (c, { desc }) => [desc(c.dataHora)],
      })
    : []
  // Gravação das ligações do PABX (o link chega uns minutos depois).
  // + ligação pelo WhatsApp (print) e o botão "não foi conversa" (2026-11-17).
  const idsAuto = contatos.filter((c) => c.origem === 'ligacao_automatica' || (c.tipo === 'ligacao' && c.origem === 'manual')).map((c) => c.id)
  const gravacaoPorContato = new Map<number, { ligacaoId: number; partes: number }>()
  const ligacaoPorContato = new Map<number, { id: number; efetiva: boolean; tiradaPeloBotao: boolean; print: string | null }>()
  for (let i = 0; i < idsAuto.length; i += 500) {
    for (const l of await db
      .select({
        id: pabxLigacoesProcessadas.id,
        registroContatoId: pabxLigacoesProcessadas.registroContatoId,
        link: pabxLigacoesProcessadas.linkGravacao,
        efetiva: pabxLigacoesProcessadas.efetiva,
        naoEfetivaPorId: pabxLigacoesProcessadas.naoEfetivaPorId,
        anexoPrint: pabxLigacoesProcessadas.anexoPrint,
      })
      .from(pabxLigacoesProcessadas)
      .where(inArray(pabxLigacoesProcessadas.registroContatoId, idsAuto.slice(i, i + 500)))) {
      if (!l.registroContatoId) continue
      if (l.link) gravacaoPorContato.set(l.registroContatoId, { ligacaoId: l.id, partes: l.link.split('\n').filter(Boolean).length })
      ligacaoPorContato.set(l.registroContatoId, { id: l.id, efetiva: !!l.efetiva, tiradaPeloBotao: !!l.naoEfetivaPorId, print: l.anexoPrint })
    }
  }
  const contatosPorFunil = new Map<number, typeof contatos>()
  for (const c of contatos) {
    const lista = contatosPorFunil.get(c.funilMensalId) ?? []
    lista.push(c)
    contatosPorFunil.set(c.funilMensalId, lista)
  }

  // Pedidos de descarte/transferência pendentes de aprovação — vira uma
  // etiqueta no card pra não esquecer que tem algo em aberto naquele cliente.
  const clienteIds = funis.map((f) => f.cliente.id)
  const pedidosPendentes = clienteIds.length
    ? await db.query.solicitacoesCarteira.findMany({
        where: and(inArray(solicitacoesCarteira.clienteId, clienteIds), eq(solicitacoesCarteira.status, 'pendente')),
      })
    : []
  const pedidoPorCliente = new Map(pedidosPendentes.map((p) => [p.clienteId, p.tipo]))
  // Detalhe do pedido pra coluna "Descarte / Transferência" do Kanban da
  // Odin Tubos (pedido do João, 2026-11-05): o gestor lê o motivo e já
  // aprova/recusa ali mesmo, na visão de todos os vendedores.
  const solicitantes = pedidosPendentes.length
    ? await db.query.users.findMany({
        where: (u, { inArray }) => inArray(u.id, [...new Set(pedidosPendentes.map((p) => p.vendedorSolicitanteId))]),
        columns: { id: true, name: true },
      })
    : []
  const nomeSolicitante = new Map(solicitantes.map((u) => [u.id, u.name]))
  const pedidoCarteiraPorCliente = new Map(
    pedidosPendentes.map((p) => [
      p.clienteId,
      { id: p.id, tipo: p.tipo, motivo: p.motivo, comprovantePath: p.comprovantePath, createdAt: p.createdAt, solicitante: nomeSolicitante.get(p.vendedorSolicitanteId) ?? null },
    ]),
  )

  // Próximo compromisso agendado (não concluído) de cada cliente — pra
  // aparecer já no card do Kanban (não só no Calendário), pedido direto do
  // João pra não precisar abrir o card só pra saber se tem um agendamento
  // em aberto. Ordenado por data ascendente e pegando o primeiro por
  // cliente cobre tanto "próximo compromisso futuro" quanto "compromisso
  // atrasado que ainda não foi marcado como concluído" (o mais antigo vence).
  const proximosCompromissos = clienteIds.length
    ? await db.query.compromissos.findMany({
        where: and(inArray(compromissos.clienteId, clienteIds), eq(compromissos.concluido, false), isNull(compromissos.deletedAt)),
        orderBy: (c, { asc }) => [asc(c.dataHora)],
      })
    : []
  const proximoCompromissoPorCliente = new Map<number, (typeof proximosCompromissos)[number]>()
  for (const c of proximosCompromissos) {
    if (c.clienteId === null) continue
    if (!proximoCompromissoPorCliente.has(c.clienteId)) proximoCompromissoPorCliente.set(c.clienteId, c)
  }

  // Clientes vinculados (matriz/filial, CNPJ duplicado etc.). Quando os dois
  // lados têm card neste mesmo board (mesmo vendedor, mesmo mês), viram UM
  // card só — o vendedor escolhe qual CNPJ faturar na hora de fechar (pedido
  // direto do João pra não ter 2 cards da mesma empresa no Kanban). Quando só
  // um lado tem card aqui (o outro está com outro vendedor, ou nem tem funil
  // aberto), fica só um aviso informativo — cada um continua com seu card.
  const vinculosBrutos = clienteIds.length
    ? await db.query.clienteVinculos.findMany({
        where: or(inArray(clienteVinculos.clienteId, clienteIds), inArray(clienteVinculos.clienteVinculadoId, clienteIds)),
      })
    : []
  const idsOutrosVinculados = [
    ...new Set(vinculosBrutos.map((v) => (clienteIds.includes(v.clienteId) ? v.clienteVinculadoId : v.clienteId))),
  ]
  const outrosVinculados = idsOutrosVinculados.length
    ? await db.query.clientes.findMany({
        where: or(...idsOutrosVinculados.map((id) => eq(clientes.id, id)))!,
        columns: { id: true, razaoSocial: true, codigo: true, cnpj: true },
      })
    : []

  const funilPorClienteId = new Map(funis.map((f) => [f.cliente.id, f]))
  const idsFundidos = new Set<number>()
  const cnpjsDisponiveisPorFunilPrimario = new Map<
    number,
    { clienteId: number; razaoSocial: string; codigo: string | null; cnpj: string | null }[]
  >()
  const vinculosPorCliente = new Map<number, { id: number; razaoSocial: string; codigo: string | null; cnpj: string | null }[]>()

  for (const v of vinculosBrutos) {
    const funilA = funilPorClienteId.get(v.clienteId)
    const funilB = funilPorClienteId.get(v.clienteVinculadoId)

    // Só funde quando os dois cards são do MESMO vendedor — no Kanban do
    // admin em "Todos os vendedores" o board mistura donos diferentes, e
    // fundir ali esconderia o card de um deles.
    //
    // Card em Negociação nunca fica escondido (caso Vera Lucia Renner,
    // 2026-12-11: contava em "Orçamentos em aberto" e o vendedor não achava
    // no Kanban). Se só um dos dois está em Negociação, é ele quem aparece;
    // se os dois estão, ou o outro já tem venda, ficam os 2 cards.
    const negA = funilA?.etapa === 'negociacao'
    const negB = funilB?.etapa === 'negociacao'
    const mostrarOsDois = !!funilA && !!funilB && ((negA && negB) || (negA && funilB.vendas.length > 0) || (negB && funilA.vendas.length > 0))
    if (funilA && funilB && funilA.vendedorId === funilB.vendedorId && !mostrarOsDois) {
      // Os dois têm card aqui — funde no card de quem vinculou primeiro
      // (`clienteId` é sempre o cliente de onde o vendedor clicou "vincular",
      // `clienteVinculadoId` é o que ele buscou e escolheu) — não no mais
      // antigo, pra não trocar qual card fica visível toda hora que alguém
      // adiciona um novo vínculo.
      // Exceção: se só o card vinculado tem venda, ele é quem aparece — senão a
      // venda some do Kanban (caso Evandro/Claudia 2026-11-25: cadastro novo
      // feito pra efetivar a venda, vinculado ao antigo).
      const [primario, secundario] = negB || (!negA && funilB.vendas.length > 0 && funilA.vendas.length === 0) ? [funilB, funilA] : [funilA, funilB]
      if (idsFundidos.has(primario.id)) continue // já é secundário de outro par — evita encadear fusões
      idsFundidos.add(secundario.id)
      const lista =
        cnpjsDisponiveisPorFunilPrimario.get(primario.id) ??
        ([
          { clienteId: primario.cliente.id, razaoSocial: primario.cliente.razaoSocial, codigo: primario.cliente.codigo, cnpj: primario.cliente.cnpj },
        ] as { clienteId: number; razaoSocial: string; codigo: string | null; cnpj: string | null }[])
      lista.push({
        clienteId: secundario.cliente.id,
        razaoSocial: secundario.cliente.razaoSocial,
        codigo: secundario.cliente.codigo,
        cnpj: secundario.cliente.cnpj,
      })
      cnpjsDisponiveisPorFunilPrimario.set(primario.id, lista)
      continue
    }

    // Só um lado (ou nenhum) tem card aqui — vira só o aviso informativo.
    const donoId = clienteIds.includes(v.clienteId) ? v.clienteId : v.clienteVinculadoId
    const outroId = donoId === v.clienteId ? v.clienteVinculadoId : v.clienteId
    const outro = outrosVinculados.find((o) => o.id === outroId)
    if (!outro) continue
    const lista = vinculosPorCliente.get(donoId) ?? []
    lista.push(outro)
    vinculosPorCliente.set(donoId, lista)
  }

  // Quando o mesmo cliente tem mais de um card no mês (múltiplos orçamentos
  // abertos em paralelo — pedido do João pra não perder o segundo orçamento
  // quando o primeiro fecha ou é perdido), numera "Orçamento 1", "Orçamento
  // 2"... na ordem em que os cards foram criados, só pra diferenciar no
  // board. Cliente com um card só não ganha rótulo nenhum.
  const funisPorCliente = new Map<number, typeof funis>()
  for (const f of funis) {
    const lista = funisPorCliente.get(f.cliente.id) ?? []
    lista.push(f)
    funisPorCliente.set(f.cliente.id, lista)
  }
  const orcamentoLabelPorFunil = new Map<number, string>()
  for (const lista of funisPorCliente.values()) {
    if (lista.length < 2) continue
    // Cadastro "CONSUMIDOR FINAL" da venda de balcão: um card por venda, não é orçamento.
    if (ehClienteBalcao(lista[0].cliente.codigo)) continue
    const ordenada = [...lista].sort((a, b) => a.id - b.id)
    ordenada.forEach((f, i) => orcamentoLabelPorFunil.set(f.id, `Orçamento ${i + 1}`))
  }

  return funis
    .filter((f) => !idsFundidos.has(f.id))
    .map((f) => ({
    funilMensalId: f.id,
    orcamentoLabel: orcamentoLabelPorFunil.get(f.id) ?? null,
    versao: f.versao,
    etapa: f.etapa,
    vendedorId: f.vendedorId,
    clienteId: f.cliente.id,
    // Venda de balcão: o card mostra quem comprou (fica na venda), não o
    // cadastro "CONSUMIDOR FINAL" que é o mesmo pra todas.
    clienteBalcao: ehClienteBalcao(f.cliente.codigo),
    razaoSocial: ehClienteBalcao(f.cliente.codigo)
      ? f.vendas.find((v) => v.nomeComprador)?.nomeComprador ?? f.cliente.razaoSocial
      : f.cliente.razaoSocial,
    telefoneWhatsapp: ehClienteBalcao(f.cliente.codigo)
      ? f.vendas.find((v) => v.telefoneComprador)?.telefoneComprador ?? null
      : f.cliente.telefoneWhatsapp,
    telefonesExtras: f.cliente.telefonesExtras,
    emailsExtras: f.cliente.emailsExtras,
    email: f.cliente.email,
    nomeContato: f.cliente.nomeContato,
    statusFiscal: f.cliente.statusFiscal,
    observacoes: f.cliente.observacoes,
    cnpj: f.cliente.cnpj,
    cpf: f.cliente.cpf,
    codigo: f.cliente.codigo,
    inscricaoEstadual: f.cliente.inscricaoEstadual,
    estado: f.cliente.estado,
    cidade: f.cliente.cidade,
    clienteVersao: f.cliente.versao,
    origemMarketing: f.cliente.origemMarketing || f.vendas.some((v) => v.origemMarketing),
    origemMarketingTipo: f.cliente.origemMarketingTipo ?? f.vendas.find((v) => v.origemMarketing)?.origemMarketingTipo ?? null,
    cadastroRapido: f.cliente.cadastroRapido,
    importadoRecentemente: f.cliente.importadoRecentemente,
    novoDoSapEm: f.cliente.novoDoSapEm,
    cadastroCrm: cadastroCrmPorCliente.get(f.cliente.id) ?? null,
    chegouNaCarteira: (() => {
      const c = chegadas.get(`${f.clienteId}:${f.vendedorId}`)
      if (!c) return null
      // Com contato depois da chegada a etiqueta já sai em chegadasNaCarteira.
      return { ...c, contatado: false }
    })(),
    classificacaoComercial: f.cliente.classificacaoComercial,
    pedidoPendente: pedidoPorCliente.get(f.cliente.id) ?? null,
    pedidoCarteira: pedidoCarteiraPorCliente.get(f.cliente.id) ?? null,
    proximoCompromisso: (() => {
      const c = proximoCompromissoPorCliente.get(f.cliente.id)
      return c ? { id: c.id, tipo: c.tipo, titulo: c.titulo, dataHora: c.dataHora } : null
    })(),
    clientesVinculados: vinculosPorCliente.get(f.cliente.id) ?? [],
    cnpjsDisponiveis: cnpjsDisponiveisPorFunilPrimario.get(f.id) ?? [],
    diasSemContato: diasDesde(f.dataUltimoContato),
    qtdTentativasContato: f.qtdTentativasContato,
    dataEntradaEtapa: f.dataEntradaEtapa,
    mesReferencia: f.mesReferencia,
    valorOrcado: f.valorOrcado,
    pdfPropostaPath: f.pdfPropostaPath,
    // Nunca iam pro card antes — reabrir um card já Perdido/Consumidor Final
    // mostrava tudo em branco (o motivo estava salvo no banco, só não
    // chegava até aqui).
    motivoPerdaCategoria: f.motivoPerdaCategoria,
    motivoPerdaOpcao: f.motivoPerdaOpcao,
    motivoPerdaItem: f.motivoPerdaItem,
    motivoPerdaObservacao: f.motivoPerdaObservacao,
    motivoPerdaConcorrente: f.motivoPerdaConcorrente,
    motivoPerdaReclassificar: f.motivoPerdaReclassificar,
    empresaRepasse: f.empresaRepasse,
    motivoRepasseObservacao: f.motivoRepasseObservacao,
    vendas: f.vendas.map((v) => ({
      id: v.id,
      valorFechado: v.valorFechado,
      condicaoPagamento: v.condicaoPagamento,
      pdfPedidoPath: v.pdfPedidoPath,
      dataFechamento: v.dataFechamento,
      tipoComprovante: v.tipoComprovante,
      faturado: v.faturado,
      numeroPedido: v.numeroPedido,
      convertidoParaOrdemId: v.convertidoParaOrdemId,
      // NF do SAP (venda automática) — botões DANFE/XML no card.
      numeroNotaFiscal: v.numeroNotaFiscal,
      pedidoSapEntry: v.pedidoSapEntry,
      pix: pixPorVenda.get(v.id) ?? null,
    })),
    // Vendas de meses anteriores ainda esperando o comprovante do PIX (não
    // entram no valor do mês — só pra dar pra anexar daqui).
    pixPendentesAnteriores: (pixAnteriorPorCliente.get(f.clienteId) ?? []).map(({ venda: v, pix }) => ({
      id: v.id,
      valorFechado: v.valorFechado,
      condicaoPagamento: v.condicaoPagamento,
      pdfPedidoPath: v.pdfPedidoPath,
      dataFechamento: v.dataFechamento,
      tipoComprovante: v.tipoComprovante,
      faturado: v.faturado,
      numeroPedido: v.numeroPedido,
      convertidoParaOrdemId: v.convertidoParaOrdemId,
      numeroNotaFiscal: v.numeroNotaFiscal,
      pedidoSapEntry: v.pedidoSapEntry,
      pix: pix as typeof pix | null,
    })),
    valorFechadoTotal: f.vendas.reduce((soma, v) => soma + v.valorFechado, 0),
    carregadoMesAnterior: f.carregadoMesAnterior,
    // Limite de crédito do SAP (selo no card) — só empresas do SAP.
    // Estourado = tem limite e passou; só à vista = limite 0 no SAP.
    ...(() => {
      const l = empresasSap.has(f.cliente.empresaId) ? limiteDaFoto(f.cliente.codigo) : null
      return {
        limiteCreditoEstourado: l && l.limite > 0 && l.disponivel <= 0 ? l : null,
        soAVista: !!l && l.limite <= 0,
      }
    })(),
    contatos: (contatosPorFunil.get(f.id) ?? []).map((c) => ({
      id: c.id,
      tipo: c.tipo,
      resultado: c.resultado,
      origem: c.origem,
      observacao: c.observacao,
      dataHora: c.dataHora,
      editavel: ctxIsAdmin || c.vendedorId === ctxUserId,
      gravacao: gravacaoPorContato.get(c.id) ?? null,
      ligacao: ligacaoPorContato.get(c.id) ?? null,
    })),
  }))
}

async function buscarFunilDoVendedor(vendedorId: number, ctxUserId: number, ctxIsAdmin: boolean, mesReferencia?: string) {
  return buscarFunilComFiltro(eq(funilMensal.vendedorId, vendedorId), ctxUserId, ctxIsAdmin, mesReferencia)
}

// Visão "Faturamento Geral" (Compretec Loja Física) — todos os cards
// Fechado/Faturamento da empresa inteira, de qualquer vendedor, não só o de
// uma pessoa. Pedido do João pra dar acesso a quem cuida do faturamento
// (ex: Daniela) sem precisar trocar de vendedor card por card.
async function buscarFaturamentoGeral(empresaId: number, ctxUserId: number, ctxIsAdmin: boolean, mesReferencia?: string) {
  const clientesDaEmpresa = await db.query.clientes.findMany({
    where: and(eq(clientes.empresaId, empresaId), isNull(clientes.deletedAt)),
    columns: { id: true },
  })
  const clienteIds = clientesDaEmpresa.map((c) => c.id)
  if (!clienteIds.length) return []
  return buscarFunilComFiltro(
    and(inArray(funilMensal.clienteId, clienteIds), inArray(funilMensal.etapa, ['fechado', 'faturamento', 'consumidor_final_loja']))!,
    ctxUserId,
    ctxIsAdmin,
    mesReferencia
  )
}

const ETAPAS_ABERTAS_FILA = ['novo', 'abordagem', 'interessado', 'negociacao', 'sem_contato']
const TAMANHO_FILA_HOJE = 20

// Card Fechado com venda que veio do pedido do SAP não volta pra trás pelo
// vendedor (João, 2026-11-11: pedido 9299 entrou, foi pra Fechado e 2 min
// depois o card foi arrastado pra Negociação — a venda ficou num card fora
// de Fechado). Admin continua podendo. Devolve o nº do pedido, se travar.
async function vendaSapNoCard(funilMensalId: number): Promise<string | null> {
  const v = await db.query.vendas.findFirst({
    where: and(eq(vendas.funilMensalId, funilMensalId), isNull(vendas.deletedAt), isNotNull(vendas.pedidoSapEntry)),
    columns: { numeroPedido: true },
  })
  return v ? (v.numeroPedido ?? '') : null
}
const msgTravaSap = (pedido: string) =>
  `Esse card tem a venda do pedido ${pedido} do SAP — não dá para tirar de "Fechado". Se o pedido foi cancelado, cancele no SAP (a venda sai sozinha) ou fale com o admin.`

export const funilRouter = router({
  meuFunil: protectedProcedure.input(z.object({ mesReferencia: z.string().optional() }).optional()).query(async ({ ctx, input }) => {
    return buscarFunilDoVendedor(ctx.user.id, ctx.user.id, ctx.user.role === 'admin', input?.mesReferencia)
  }),

  // "Fila de hoje" — em vez do vendedor caçar quem precisa de atenção
  // vasculhando as colunas do Kanban, aqui já vem pronto: só etapas em
  // aberto, ordenado por quem está há mais tempo sem contato (nunca
  // contatado vem primeiro — é o caso mais urgente). Cortado num tamanho de
  // fila diária razoável; o resto continua acessível pelo Kanban normal.
  filaHoje: protectedProcedure.query(async ({ ctx }) => {
    const cards = await buscarFunilDoVendedor(ctx.user.id, ctx.user.id, ctx.user.role === 'admin')
    const abertos = cards.filter((c) => ETAPAS_ABERTAS_FILA.includes(c.etapa))

    abertos.sort((a, b) => {
      const pa = a.diasSemContato ?? Infinity
      const pb = b.diasSemContato ?? Infinity
      return pb - pa
    })

    return { total: abertos.length, cards: abertos.slice(0, TAMANHO_FILA_HOJE) }
  }),

  // Admin vendo o funil (tratativa de venda) de um vendedor específico —
  // ele acompanha tudo que cada vendedor está fazendo, não só os números
  // agregados dos relatórios/painel de TV. Pode editar/excluir os contatos
  // de qualquer vendedor (mesma regra que já vale em `contatos.editar`).
  // Sem vendedorId = "Todos os vendedores": cards de todos os clientes da
  // empresa ativa num board só (pedido do João, 2026-10-19 — admin abre o
  // Kanban já vendo o total, não o 1º vendedor da lista).
  funilPorVendedor: adminProcedure
    .input(z.object({ vendedorId: z.number().optional(), mesReferencia: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      if (input.vendedorId) return buscarFunilDoVendedor(input.vendedorId, ctx.user.id, true, input.mesReferencia)
      const daEmpresa = db.select({ id: clientes.id }).from(clientes).where(eq(clientes.empresaId, ctx.empresaId))
      return buscarFunilComFiltro(inArray(funilMensal.clienteId, daEmpresa), ctx.user.id, true, input.mesReferencia)
    }),

  // Busca do Kanban pelo nº do pedido em TODOS os meses (pedido do João,
  // 2026-11-25): a busca normal só olha o mês aberto; aqui acha em qual mês
  // (e de qual vendedor) está o card com aquele pedido, pro board pular pra lá.
  // Vendedor só acha os próprios; admin acha qualquer um da empresa ativa.
  buscarPedidoTodosMeses: protectedProcedure
    .input(z.object({ termo: z.string().min(3).max(30) }))
    .query(async ({ ctx, input }) => {
      const digitos = input.termo.replace(/\D/g, '')
      if (digitos.length < 3) return []
      const ehAdmin = ctx.user.role === 'admin'
      const rows = await db
        .select({
          funilMensalId: funilMensal.id,
          mesReferencia: funilMensal.mesReferencia,
          etapa: funilMensal.etapa,
          vendedorId: funilMensal.vendedorId,
          vendedorNome: users.name,
          razaoSocial: clientes.razaoSocial,
          numeroPedido: vendas.numeroPedido,
          valorFechado: vendas.valorFechado,
        })
        .from(vendas)
        .innerJoin(funilMensal, eq(funilMensal.id, vendas.funilMensalId))
        .innerJoin(clientes, eq(clientes.id, funilMensal.clienteId))
        .leftJoin(users, eq(users.id, funilMensal.vendedorId))
        .where(
          and(
            isNull(vendas.deletedAt),
            isNull(funilMensal.deletedAt),
            isNull(clientes.deletedAt),
            eq(clientes.empresaId, ctx.empresaId),
            sql`replace(replace(replace(replace(${vendas.numeroPedido}, '.', ''), '-', ''), '/', ''), ' ', '') LIKE ${'%' + digitos + '%'}`,
            ehAdmin ? undefined : or(eq(funilMensal.vendedorId, ctx.user.id), eq(vendas.vendedorId, ctx.user.id))
          )
        )
        .orderBy(sql`${funilMensal.mesReferencia} DESC`)
        .limit(20)
      return rows
    }),

  // Cobertura de contato do mês (widget do Kanban). Denominador = carteira
  // inteira do vendedor; conta qualquer tipo de contato; CNPJ vinculado do
  // mesmo vendedor propaga. Vendedor vê a própria; admin passa vendedorId.
  coberturaContatos: protectedProcedure
    .input(z.object({ vendedorId: z.number().optional(), todos: z.boolean().optional(), mesReferencia: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      if (ctx.user.role === 'admin' && input?.todos) return coberturaContatosEmpresa(ctx.empresaId, input.mesReferencia ?? mesReferenciaAtual())
      const alvo = ctx.user.role === 'admin' && input?.vendedorId ? input.vendedorId : ctx.user.id
      return coberturaContatosVendedor(ctx.empresaId, alvo, input?.mesReferencia ?? mesReferenciaAtual())
    }),

  // "Painel do dia" do topo do Kanban (ver lib/painelDoDia.ts) — mesma
  // regra de quem vê o quê da cobertura acima.
  painelDoDia: protectedProcedure
    .input(z.object({ vendedorId: z.number().optional(), todos: z.boolean().optional(), mesReferencia: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const mes = input?.mesReferencia ?? mesReferenciaAtual()
      if (ctx.user.role === 'admin' && input?.todos) return painelDoDia(ctx.empresaId, { todos: true }, mes)
      const alvo = ctx.user.role === 'admin' && input?.vendedorId ? input.vendedorId : ctx.user.id
      return painelDoDia(ctx.empresaId, { vendedorId: alvo }, mes)
    }),

  // Visão "Faturamento Geral" — todos os cards Fechado/Faturamento da
  // empresa, juntando todos os vendedores num board só. Feito pro pedido do
  // João de dar acesso à Daniela (cuida do faturamento da Compretec Loja
  // Física) sem ela precisar ficar trocando de vendedor um por um.
  funilFaturamentoGeral: adminOrFeatureProcedure('faturamento_geral')
    .input(z.object({ mesReferencia: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      return buscarFaturamentoGeral(ctx.empresaId, ctx.user.id, ctx.user.role === 'admin', input?.mesReferencia)
    }),

  moverEtapa: protectedProcedure
    .input(
      z.object({
        funilMensalId: z.number(),
        versao: z.number(),
        etapa: z.enum(ETAPA_VALUES),
        valorOrcado: z.number().optional(),
        valorFechado: z.number().optional(),
        condicaoPagamento: z.string().optional(),
        numeroPedido: z.string().optional(),
        tipoComprovante: z.enum(['cupom_fiscal', 'nota_fiscal']).optional(),
        pdfPedidoPath: z.string().optional(),
        comprovantesPix: z.array(z.object({ path: z.string().min(1).max(500), nome: z.string().max(255).nullable() })).max(15).optional(),
        clienteBalcaoPix: z.boolean().optional(),
        pdfPropostaPath: z.string().optional(),
        clienteIdFaturamento: z.number().optional(),
        // Só pra card de mês passado (ver dataFechamentoDoCard): YYYY-MM-DD.
        dataPedido: z.string().optional(),
        motivoPerdaCategoria: z.enum(CATEGORIAS_PERDA).optional(),
        motivoPerdaOpcao: z.string().optional(),
        motivoPerdaItem: z.string().optional(),
        motivoPerdaObservacao: z.string().optional(),
        motivoPerdaConcorrente: z.string().optional(),
        empresaRepasse: z.enum(['tubos_conexoes', 'compressores', 'outra']).optional(),
        motivoRepasseObservacao: z.string().optional(),
        itens: z
          .array(
            z.object({
              descricao: z.string().min(1),
              quantidade: z.number().optional(),
              valorUnitario: z.number().optional(),
            })
          )
          .optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const funil = await db.query.funilMensal.findFirst({ where: eq(funilMensal.id, input.funilMensalId) })
      if (!funil) throw new Error('Card não encontrado')
      if (ctx.user.role !== 'admin' && funil.vendedorId !== ctx.user.id) {
        // Único caso em que alguém sem ser dono do card pode mexer: mover
        // Fechado → Faturamento ou Fechado → Consumidor Final (loja), e só
        // quem tem a feature 'faturamento_geral' (ex: Daniela, que processa
        // faturamento de todos os vendedores).
        const podeMoverFaturamento =
          funil.etapa === 'fechado' &&
          (input.etapa === 'faturamento' || input.etapa === 'consumidor_final_loja') &&
          (await temFeature(ctx.user.id, 'faturamento_geral'))
        if (!podeMoverFaturamento) throw new Error('Acesso negado')
      }

      if (funil.etapa === 'fechado' && !['fechado', 'faturamento', 'consumidor_final_loja'].includes(input.etapa) && ctx.user.role !== 'admin') {
        const pedidoSap = await vendaSapNoCard(funil.id)
        if (pedidoSap !== null) throw new Error(msgTravaSap(pedidoSap))
      }

      if (funil.etapa === 'novo' && input.etapa !== 'novo' && funil.qtdTentativasContato === 0) {
        throw new Error('Registre ao menos um contato antes de mover este cliente para fora de "Novo".')
      }

      const updates: Record<string, unknown> = {
        etapa: input.etapa,
        dataEntradaEtapa: agoraSqlite(),
        valorOrcado: input.valorOrcado ?? null,
        updatedAt: agoraSqlite(),
        versao: input.versao + 1,
      }
      // Só sobrescreve quando vier um PDF novo (reanexar uma proposta
      // revisada) — sem isso, mover pra outra etapa sem mexer no PDF não
      // pode apagar o que já tinha sido salvo antes.
      if (input.pdfPropostaPath) updates.pdfPropostaPath = input.pdfPropostaPath

      // Buscada uma vez só, fora do `if` de "fechado" específico, porque é
      // usada em dois pontos: validar número do pedido obrigatório logo
      // abaixo, e decidir se lança automaticamente no Caixa mais adiante.
      const empresa = await db.query.empresas.findFirst({ where: eq(empresas.id, ctx.empresaId) })

      // Card que já tem venda (ex.: veio do pedido do SAP e alguém tirou de
      // Fechado sem querer — pedido 9299, 2026-11-11): voltar pra Fechado só
      // muda a etapa, sem pedir PDF nem criar outra venda.
      const voltaComVendaExistente =
        input.etapa === 'fechado' &&
        funil.etapa !== 'fechado' &&
        !!(await db.query.vendas.findFirst({ where: and(eq(vendas.funilMensalId, funil.id), isNull(vendas.deletedAt)), columns: { id: true } }))

      if (input.etapa === 'fechado' && !voltaComVendaExistente) {
        // `moverEtapa` só cobre a *primeira* venda (é o que efetivamente
        // muda a etapa) — reenviar "fechado" com o cliente já fechado
        // duplicaria a venda. Pra comprar de novo no mesmo mês é
        // `vendas.registrar`, sem passar por aqui.
        if (funil.etapa === 'fechado') {
          throw new Error('Este cliente já está fechado esse mês. Use "Registrar nova venda" pra lançar outro pedido.')
        }
        if (input.valorFechado === undefined) throw new Error('Informe o valor fechado.')
        // Venda que já entrou sozinha pelo pedido do SAP (lib/sapVendasAuto.ts) — não duplica.
        const jaSap = await vendaJaVeioDoSap(input.clienteIdFaturamento ?? funil.clienteId, input.valorFechado)
        if (jaSap) throw new Error(`Esta venda já entrou sozinha pelo pedido ${jaSap.numeroPedido ?? ''} do SAP — não precisa registrar de novo.`)
        if (!input.pdfPedidoPath) throw new Error('Anexe o PDF do pedido/nota para fechar a venda.')

        // Compretec Loja Física exige número do pedido em qualquer venda, não
        // só na venda rápida — inclusive pra cliente padrão/negociado normal.
        await exigirComprovanteNoFechamento(empresa?.slug, input.condicaoPagamento, input.comprovantesPix)
        if (exigeNumeroPedido(empresa?.slug) && !input.numeroPedido?.trim()) {
          throw new Error('Informe o número do pedido.')
        }
      }

      if (input.etapa === 'faturamento' && funil.etapa !== 'fechado') {
        throw new Error('Só é possível mover pra Faturamento a partir de "Fechado".')
      }

      if (input.etapa === 'outras_linhas_ppr_verde' && empresa?.slug !== 'odin-tubos') {
        throw new Error('Etapa "Outras Linhas / PPR Verde" disponível só pra Odin Tubos e Conexões.')
      }

      // Motivo de perda travado (João, 2026-11-27): card que já está Perdido
      // com o motivo escrito não deixa reescrever o texto — o vendedor só
      // acrescenta ("Adicionar informação", motivosPerda.complementar). E
      // salvar de novo não muda a data da perda (antes ia pra hoje e o
      // perdido pulava de dia/mês).
      const motivoTravado = funil.etapa === 'perdido' && input.etapa === 'perdido' && motivoPerdaJaRegistrado(funil)
      if (motivoTravado) {
        if (motivoPerdaMudou(funil, input)) throw new Error(MSG_MOTIVO_TRAVADO)
        updates.dataEntradaEtapa = funil.dataEntradaEtapa
      } else if (input.etapa === 'perdido') {
        const erro = erroMotivoPerda(input.motivoPerdaCategoria, input.motivoPerdaObservacao, input.motivoPerdaConcorrente, input.motivoPerdaItem) ?? (await erroNaoCompramosExisteNoSap(input.motivoPerdaItem))
        if (erro) throw new Error(erro)
        await auditarTrocaMotivo(funil, input.motivoPerdaCategoria!, input.motivoPerdaObservacao!, ctx.user.id)
        updates.motivoPerdaCategoria = input.motivoPerdaCategoria
        updates.motivoPerdaOpcao = input.motivoPerdaOpcao ?? null
        updates.motivoPerdaItem = input.motivoPerdaItem?.trim() || null
        updates.motivoPerdaObservacao = input.motivoPerdaObservacao!.trim()
        updates.motivoPerdaConcorrente = input.motivoPerdaCategoria === 'preco_concorrente' ? input.motivoPerdaConcorrente!.trim() : null
        // Perda nova: setor ainda não viu.
        updates.motivoPerdaReclassificar = false
        updates.motivoPerdaVistoPor = null
        updates.motivoPerdaVistoEm = null
      }

      if (input.etapa === 'consumidor_final') {
        if (!input.empresaRepasse) {
          throw new Error('Informe para qual empresa este cliente foi repassado.')
        }
        updates.empresaRepasse = input.empresaRepasse
        updates.motivoRepasseObservacao = input.motivoRepasseObservacao ?? null
      }

      const updated = await db
        .update(funilMensal)
        .set(updates)
        .where(and(eq(funilMensal.id, input.funilMensalId), eq(funilMensal.versao, input.versao)))
      if (updated.rowsAffected === 0) {
        throw new Error('Este card foi alterado por outra pessoa enquanto você editava. Recarregue a página e tente de novo.')
      }

      if (input.etapa !== funil.etapa) {
        await registrarAuditoria({
          tabela: 'funil_mensal',
          registroId: input.funilMensalId,
          acao: 'mudar_etapa',
          campo: 'etapa',
          valorAnterior: funil.etapa,
          valorNovo: input.etapa,
          alteradoPor: ctx.user.id,
        })
      }

      if (input.etapa === 'fechado' && !voltaComVendaExistente) {
        // Cliente com CNPJ vinculado (matriz/filial, cadastro duplicado) —
        // o vendedor escolhe qual CNPJ recebe a venda; por padrão é o
        // próprio cliente do card.
        const clienteFaturamentoId = input.clienteIdFaturamento ?? funil.clienteId
        if (clienteFaturamentoId !== funil.clienteId) {
          await validarClienteFaturamento(funil.clienteId, clienteFaturamentoId, ctx.empresaId)
        }

        const dataFechamento = dataFechamentoDoCard(funil.mesReferencia, input.dataPedido)
        await db
          .update(clientes)
          .set({ dataUltimaCompra: sql`max(coalesce(${clientes.dataUltimaCompra}, ''), ${dataFechamento})` })
          .where(eq(clientes.id, clienteFaturamentoId))

        const vendaResult = await db.insert(vendas).values({
          funilMensalId: input.funilMensalId,
          dataFechamento,
          clienteId: clienteFaturamentoId,
          vendedorId: funil.vendedorId,
          mesReferencia: funil.mesReferencia,
          valorFechado: input.valorFechado!,
          condicaoPagamento: input.condicaoPagamento ?? null,
          numeroPedido: input.numeroPedido || null,
          tipoComprovante: input.tipoComprovante ?? null,
          pdfPedidoPath: input.pdfPedidoPath,
        })
        const vendaId = Number(vendaResult.lastInsertRowid)
        await gravarComprovanteDoFechamento(vendaId, input.comprovantesPix, ctx.user.id, input.clienteBalcaoPix)
        void avisarVendedorPix(vendaId)

        // Odin Compressores (Carteira da Bruna) — vira Pedido de verdade no
        // módulo Pedidos, sem sair da Carteira (a única coisa que ela usa).
        await criarOrdemPecaSeOdinCompressores({
          empresaId: ctx.empresaId,
          vendaId,
          clienteId: clienteFaturamentoId,
          vendedorId: funil.vendedorId,
          criadoPorId: ctx.user.id,
          valorFechado: input.valorFechado!,
          numeroPedido: input.numeroPedido || null,
        })

        // Mesma regra da venda rápida (ver `vendas.registrarVendaRapida`):
        // fechamento normal do Kanban em Dinheiro também soma no Caixa da
        // Compretec Loja Física — pedido do João, antes só balcão contava.
        if (empresa?.slug === SLUG_VENDA_RAPIDA && input.condicaoPagamento === 'Dinheiro') {
          const clienteFaturamento = await db.query.clientes.findFirst({ where: eq(clientes.id, clienteFaturamentoId) })
          await db.insert(caixaMovimentacoes).values({
            empresaId: ctx.empresaId,
            tipo: 'entrada',
            valor: input.valorFechado!,
            data: hojeBrString(),
            descricao: `Venda fechada — ${clienteFaturamento?.razaoSocial ?? clienteFaturamentoId}`,
            origemVendaId: vendaId,
            criadoPor: ctx.user.id,
          })
        }

        // Itens são opcionais (o vendedor pode fechar só com o valor total e o
        // PDF, sem detalhar item a item) — mas quando informados, alimentam o
        // relatório "itens mais comprados" e o histórico do cliente, que antes
        // só seriam preenchidos pela extração de PDF via IA (bloco 11, ainda
        // bloqueado sem chave da Anthropic).
        if (input.itens?.length) {
          await db.insert(itensPedido).values(
            input.itens.map((item) => ({
              vendaId,
              clienteId: clienteFaturamentoId,
              descricao: item.descricao,
              quantidade: item.quantidade ?? null,
              valorUnitario: item.valorUnitario ?? null,
              valorTotal: item.quantidade != null && item.valorUnitario != null ? item.quantidade * item.valorUnitario : null,
            }))
          )
        }
      }

      return { success: true }
    }),

  // Salva o PDF de proposta/orçamento assim que o vendedor anexa, sem
  // esperar ele clicar em "Salvar etapa" — anexar só subia o arquivo pro
  // disco (pra IA ler os itens) mas não persistia a referência em lugar
  // nenhum até o formulário de mover etapa ser submetido, e como o card já
  // podia estar em Negociação (sem nenhuma mudança de etapa pra disparar o
  // submit), o vendedor via o anexo "sumir" ao reabrir o card. Não mexe em
  // etapa/versão/valor orçado — só grava o caminho do PDF.
  anexarProposta: protectedProcedure
    .input(z.object({ funilMensalId: z.number(), pdfPropostaPath: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const funil = await db.query.funilMensal.findFirst({ where: eq(funilMensal.id, input.funilMensalId) })
      if (!funil) throw new Error('Card não encontrado')
      if (ctx.user.role !== 'admin' && funil.vendedorId !== ctx.user.id) throw new Error('Acesso negado')

      await db
        .update(funilMensal)
        .set({ pdfPropostaPath: input.pdfPropostaPath, updatedAt: agoraSqlite() })
        .where(eq(funilMensal.id, input.funilMensalId))

      return { success: true }
    }),

  // Abre um segundo (ou terceiro...) orçamento pro mesmo cliente, sem mexer
  // no card original — o vendedor as vezes cotação mais de um pedido em
  // paralelo (ex: peça A e peça B, negociados em ritmos diferentes) e
  // precisa fechar um e perder o outro sem que um afete o outro. Também
  // libera a partir de Perdido: o cliente pode voltar a negociar depois de
  // ter perdido um pedido anterior, sem precisar recriar o relacionamento
  // desde Novo/Abordagem/Interessado.
  criarOrcamento: protectedProcedure
    .input(z.object({ funilMensalId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const origem = await db.query.funilMensal.findFirst({ where: eq(funilMensal.id, input.funilMensalId) })
      if (!origem) throw new Error('Card não encontrado')
      if (ctx.user.role !== 'admin' && origem.vendedorId !== ctx.user.id) {
        // Mesma exceção de moverEtapa/atualizarFaturamento: quem processa
        // faturamento de todos os vendedores (ex: Daniela) pode abrir um
        // segundo orçamento a partir de um card em Faturamento que não é dela.
        if (!(await temFeature(ctx.user.id, 'faturamento_geral'))) throw new Error('Acesso negado')
      }
      if (
        origem.etapa !== 'negociacao' &&
        origem.etapa !== 'fechado' &&
        origem.etapa !== 'faturamento' &&
        origem.etapa !== 'perdido'
      ) {
        throw new Error('Só é possível abrir um novo orçamento a partir de Negociação, Fechado, Faturamento ou Perdido.')
      }

      const result = await db.insert(funilMensal).values({
        clienteId: origem.clienteId,
        vendedorId: origem.vendedorId,
        mesReferencia: origem.mesReferencia,
        etapa: 'negociacao',
        dataEntradaEtapa: agoraSqlite(),
      })
      return { funilMensalId: Number(result.lastInsertRowid) }
    }),

  // "Cancelar pedido" — só a partir de "Fechado". Pedido do João, 2026-09-02:
  // toda Carteira (todas as empresas) precisa disso pro vendedor conseguir
  // desfazer um fechamento errado/cancelado pelo cliente, sem precisar pedir
  // pro admin mexer no banco. Diferente de só mudar a etapa (que já era
  // tecnicamente possível arrastando pra "Perdido" e não fazia nada com o
  // dinheiro): aqui a(s) venda(s) do mês em aberto desse card são
  // canceladas de verdade (deletedAt), então somem do faturamento/relatórios
  // — junto com qualquer lançamento de Caixa que tenha nascido delas
  // (Compretec Loja Física) e qualquer Pedido que tenha nascido delas
  // (Odin Compressores, ver vendaParaOrdemPeca.ts).
  cancelarPedidoFechado: protectedProcedure
    .input(
      z.object({
        funilMensalId: z.number(),
        versao: z.number(),
        novaEtapa: z.enum(ETAPAS_CANCELAMENTO),
        motivoCancelamento: z.string().min(1, 'Explique por que esse pedido está sendo cancelado.'),
        motivoPerdaCategoria: z.enum(CATEGORIAS_PERDA).optional(),
        motivoPerdaOpcao: z.string().optional(),
        motivoPerdaItem: z.string().optional(),
        motivoPerdaObservacao: z.string().optional(),
        motivoPerdaConcorrente: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const funil = await db.query.funilMensal.findFirst({ where: eq(funilMensal.id, input.funilMensalId) })
      if (!funil) throw new Error('Card não encontrado')
      if (ctx.user.role !== 'admin' && funil.vendedorId !== ctx.user.id) throw new Error('Acesso negado')
      if (funil.etapa !== 'fechado') throw new Error('Só é possível cancelar um pedido que está na etapa "Fechado".')
      if (ctx.user.role !== 'admin') {
        const pedidoSap = await vendaSapNoCard(funil.id)
        if (pedidoSap !== null) throw new Error(msgTravaSap(pedidoSap))
      }

      if (input.novaEtapa === 'perdido') {
        const erro = erroMotivoPerda(input.motivoPerdaCategoria, input.motivoPerdaObservacao, input.motivoPerdaConcorrente, input.motivoPerdaItem) ?? (await erroNaoCompramosExisteNoSap(input.motivoPerdaItem))
        if (erro) throw new Error(erro)
      }

      const vendasAbertas = await db.query.vendas.findMany({
        where: and(eq(vendas.funilMensalId, funil.id), isNull(vendas.deletedAt)),
      })
      if (vendasAbertas.length === 0) throw new Error('Nenhuma venda em aberto encontrada nesse card pra cancelar.')

      const agora = agoraSqlite()

      for (const venda of vendasAbertas) {
        await db.update(vendas).set({ deletedAt: agora }).where(eq(vendas.id, venda.id))
        await registrarAuditoria({
          tabela: 'vendas',
          registroId: venda.id,
          acao: 'excluir',
          campo: 'deletedAt',
          valorNovo: agora,
          alteradoPor: ctx.user.id,
        })

        // Reverte a entrada de Caixa que essa venda tinha gerado sozinha
        // (Compretec Loja Física, condição "Dinheiro") — senão o dinheiro
        // continua contando lá mesmo com a venda cancelada.
        await db
          .update(caixaMovimentacoes)
          .set({ deletedAt: agora })
          .where(and(eq(caixaMovimentacoes.origemVendaId, venda.id), isNull(caixaMovimentacoes.deletedAt)))

        // Cancela o Pedido que essa venda tinha gerado sozinha (Odin
        // Compressores) — só se ele ainda estiver ativo (se já foi
        // faturado/concluído, não desfaz sozinho, precisa de ação manual).
        if (venda.convertidoParaOrdemId) {
          const ordem = await db.query.ordens.findFirst({ where: eq(ordens.id, venda.convertidoParaOrdemId) })
          if (ordem && ordem.status === 'ativo') {
            await db
              .update(ordens)
              .set({ status: 'cancelado', cancelMotivo: `Venda cancelada na Carteira: ${input.motivoCancelamento}`, canceladoPor: ctx.user.id, canceladoEm: agora })
              .where(eq(ordens.id, ordem.id))
            await registrarHistoricoOrdem({
              ordemId: ordem.id,
              userId: ctx.user.id,
              action: 'cancelled',
              description: `Pedido cancelado automaticamente — venda cancelada na Carteira: ${input.motivoCancelamento}`,
              stage: ordem.stage,
            })
          }
        }
      }

      const updates: Record<string, unknown> = {
        etapa: input.novaEtapa,
        dataEntradaEtapa: agora,
        updatedAt: agora,
        versao: input.versao + 1,
      }
      if (input.novaEtapa === 'perdido') {
        await auditarTrocaMotivo(funil, input.motivoPerdaCategoria!, input.motivoPerdaObservacao!, ctx.user.id)
        updates.motivoPerdaCategoria = input.motivoPerdaCategoria
        updates.motivoPerdaOpcao = input.motivoPerdaOpcao ?? null
        updates.motivoPerdaItem = input.motivoPerdaItem?.trim() || null
        updates.motivoPerdaObservacao = input.motivoPerdaObservacao!.trim()
        updates.motivoPerdaConcorrente = input.motivoPerdaCategoria === 'preco_concorrente' ? input.motivoPerdaConcorrente!.trim() : null
        updates.motivoPerdaReclassificar = false
        updates.motivoPerdaVistoPor = null
        updates.motivoPerdaVistoEm = null
      }

      const updated = await db
        .update(funilMensal)
        .set(updates)
        .where(and(eq(funilMensal.id, input.funilMensalId), eq(funilMensal.versao, input.versao)))
      if (updated.rowsAffected === 0) {
        throw new Error('Este card foi alterado por outra pessoa enquanto você editava. Recarregue a página e tente de novo.')
      }

      await registrarAuditoria({
        tabela: 'funil_mensal',
        registroId: input.funilMensalId,
        acao: 'mudar_etapa',
        campo: 'etapa',
        valorAnterior: 'fechado',
        valorNovo: `${input.novaEtapa} (pedido cancelado: ${input.motivoCancelamento})`,
        alteradoPor: ctx.user.id,
      })

      return { success: true, vendasCanceladas: vendasAbertas.length }
    }),

  // Roda sozinho todo início de mês (scheduler.ts), mas o admin também pode
  // forçar manualmente — útil pra testar sem esperar o mês virar, ou como
  // rede de segurança se o servidor ficou fora do ar na virada.
  // Clientes parados em "Consumidor Final / Repassado" (sem card no mês) —
  // somem do Kanban; aqui dá pra ver e trazer de volta. Vendedor vê os dele;
  // admin vê de um vendedor ou de todos da empresa.
  clientesParados: protectedProcedure
    .input(z.object({ vendedorId: z.number().optional(), clienteId: z.number().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const alvo = ctx.user.role === 'admin' ? input?.vendedorId : ctx.user.id
      return listarClientesParados(ctx.empresaId, alvo, input?.clienteId)
    }),

  voltarParaCarteira: protectedProcedure
    .input(z.object({ clienteId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role !== 'admin') {
        const cl = await db.query.clientes.findFirst({ where: eq(clientes.id, input.clienteId), columns: { vendedorAtualId: true } })
        if (!cl || cl.vendedorAtualId !== ctx.user.id) throw new Error('Só o vendedor do cliente (ou um admin) pode trazer ele de volta')
      }
      const r = await voltarClienteParadoParaCarteira(ctx.empresaId, input.clienteId)
      await registrarAuditoria({
        tabela: 'funil_mensal',
        registroId: r.funilMensalId,
        acao: 'criar',
        campo: 'voltar_para_carteira',
        valorNovo: `cliente ${input.clienteId} voltou do Consumidor Final para Novo`,
        alteradoPor: ctx.user.id,
      })
      return r
    }),

  rodarResetMensal: adminProcedure.mutation(async () => {
    return executarResetMensal()
  }),

  // Exclui um card do Kanban direto (não é a Lixeira — o cliente continua
  // existindo, só esse card/pipeline do mês some). Não existia nenhum jeito
  // de fazer isso pela tela antes (só via SQL direto) — pedido do João.
  // Era superAdminProcedure (só ele); virou featureProcedure em 2026-09-29
  // pra dar pra delegar a admins específicos (Permissões > 'funil_excluir_
  // card') sem abrir mão do controle — cada admin concedido só mexe nos
  // cards da PRÓPRIA empresa ativa (ver checagem de empresa logo abaixo,
  // que antes não existia porque só o superAdmin chegava aqui).
  excluirCard: featureProcedure('funil_excluir_card')
    .input(z.object({ funilMensalId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const funil = await db.query.funilMensal.findFirst({
        where: eq(funilMensal.id, input.funilMensalId),
        with: { cliente: { columns: { empresaId: true } } },
      })
      if (!funil || funil.deletedAt) throw new Error('Card não encontrado')
      if (funil.cliente.empresaId !== ctx.empresaId) throw new Error('Card não encontrado')

      const agora = agoraSqlite()
      await db.update(funilMensal).set({ deletedAt: agora }).where(eq(funilMensal.id, input.funilMensalId))

      // Sem isso, vendas já lançadas nesse card continuam com deletedAt nulo
      // e seguem somando pra sempre no Painel Financeiro/relatórios mesmo
      // com o card fora do Kanban — foi exatamente isso que gerou um
      // "fantasma" de R$100 mil no total de agosto da Compretec Loja
      // Física (2026-08-18).
      const vendasDoCard = await db.query.vendas.findMany({
        where: and(eq(vendas.funilMensalId, input.funilMensalId), isNull(vendas.deletedAt)),
      })
      if (vendasDoCard.length) {
        await db.update(vendas).set({ deletedAt: agora }).where(eq(vendas.funilMensalId, input.funilMensalId))
        await db
          .update(caixaMovimentacoes)
          .set({ deletedAt: agora })
          .where(inArray(caixaMovimentacoes.origemVendaId, vendasDoCard.map((v) => v.id)))
      }

      await registrarAuditoria({
        tabela: 'funil_mensal',
        registroId: input.funilMensalId,
        acao: 'excluir',
        alteradoPor: ctx.user.id,
      })
      return { success: true }
    }),
})

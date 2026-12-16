// Estantes de prateleira pros itens pequenos (João, 2026-12-16). Estante =
// porta-pallet com tipo 'estante'; cada caixa é uma vaga (andar = nível,
// posição = caixa), código E01-3-C04. Guardar, tirar, pedido de mudança,
// ficha e relatórios são os mesmos das peças nos porta-pallets. Novo aqui:
// mínimo por caixa e reposição a partir do porta-pallet.
import { useState } from 'react'
import { Pencil, Trash2, Plus, AlertTriangle, ClipboardList, Check, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { trpc } from '../../lib/trpc'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import Select from '../../components/ui/Select'
import { Input } from '../../components/ui/Input'
import { codigoLocal, faltaNaCaixa, type Rack, type Vaga } from '../Estoque'

const num = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }))
const pad2 = (n: number) => String(n).padStart(2, '0')

// Próximo código livre: E01, E02...
export function proximoCodigoEstante(racks: { codigo: string }[]) {
  let n = 1
  while (racks.some((r) => r.codigo.toUpperCase() === `E${pad2(n)}`)) n++
  return `E${pad2(n)}`
}

export function CartaoEstante({ rack, selecionado, onClick }: { rack: Rack; selecionado: boolean; onClick: () => void }) {
  const usadas = rack.vagas.filter((v) => v.maquinas.length > 0).length
  const repor = rack.vagas.filter((v) => faltaNaCaixa(v)).length
  const niveis = Math.max(rack.andaresCount, ...rack.vagas.map((v) => v.andar), 1)
  return (
    <button onClick={onClick} className={`text-left bg-dark-800 border rounded-xl p-3 transition-colors ${selecionado ? 'border-gold-500 ring-1 ring-gold-500/50' : 'border-dark-600 hover:border-dark-500'}`}>
      <div className="flex items-center justify-between gap-1">
        <span className="text-sm font-bold text-dark-100">{rack.codigo}</span>
        <span className="rounded bg-slate-700 px-1.5 text-[10px] font-semibold text-slate-200">estante</span>
      </div>
      <p className="text-xs text-dark-400 mt-1">{niveis} nível(is) · {rack.vagas.length} caixas</p>
      <p className="text-xs text-dark-400">{usadas}/{rack.vagas.length} com item{repor > 0 && <span className="text-red-400"> · {repor} p/ repor</span>}</p>
    </button>
  )
}

// Estante aberta: níveis de cima pra baixo, como no galpão.
export function DetalheEstante({ rack, onEditar, onExcluir, onAbrirCaixa, onExcluirCaixa }: { rack: Rack; onEditar: () => void; onExcluir: () => void; onAbrirCaixa: (vagaId: number) => void; onExcluirCaixa: (v: Vaga) => void }) {
  const utils = trpc.useUtils()
  const [qtd, setQtd] = useState<Record<number, string>>({})
  const criarMut = trpc.estoque.criarVagas.useMutation({ onSuccess: () => { toast.success('Caixa(s) adicionada(s)'); utils.estoque.invalidate() }, onError: (e) => toast.error(e.message) })
  const niveis = Math.max(rack.andaresCount, ...rack.vagas.map((v) => v.andar), 1)
  const usadas = rack.vagas.filter((v) => v.maquinas.length > 0).length
  const repor = rack.vagas.filter((v) => faltaNaCaixa(v))
  return (
    <div className="bg-dark-800 border border-dark-600 rounded-xl p-4 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="text-lg font-bold text-dark-100">Estante {rack.codigo}</h3>
        <div className="flex items-center gap-3">
          <button onClick={onEditar} className="flex items-center gap-1 text-xs text-dark-400 hover:text-gold-400"><Pencil size={12} /> Editar</button>
          <button onClick={onExcluir} className="flex items-center gap-1 text-xs text-dark-400 hover:text-red-400"><Trash2 size={12} /> Excluir</button>
        </div>
      </div>
      {rack.observacoes && <p className="text-sm text-dark-400">{rack.observacoes}</p>}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-dark-400">
        <span><b className="text-dark-100">{usadas}</b> de {rack.vagas.length} caixas com item</span>
        <span><b className="text-green-400">{rack.vagas.length - usadas}</b> livres</span>
        <span><b className={repor.length ? 'text-red-400' : 'text-dark-100'}>{repor.length}</b> abaixo do mínimo</span>
      </div>
      {repor.length > 0 && (
        <p className="flex items-center gap-1.5 rounded-lg border border-red-800/60 bg-red-950/40 px-3 py-2 text-xs text-red-200">
          <AlertTriangle size={14} /> Caixas para repor: {repor.map((v) => codigoLocal(rack.codigo, v.andar, v.posicao, null, 'estante')).join(', ')} — abra a caixa e clique em Repor.
        </p>
      )}

      {Array.from({ length: niveis }, (_, i) => niveis - i).map((nivel) => {
        const caixas = rack.vagas.filter((v) => v.andar === nivel).sort((a, b) => a.posicao - b.posicao)
        return (
          <div key={nivel} className="border-t border-dark-700 pt-3">
            <p className="text-xs font-semibold text-dark-500 mb-2">Nível {nivel}{nivel === 1 ? ' (embaixo)' : nivel === niveis ? ' (em cima)' : ''}</p>
            <div className="grid gap-1.5 mb-2" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(caixas.length, 1), 8)}, minmax(0, 1fr))` }}>
              {caixas.map((v) => {
                const falta = faltaNaCaixa(v)
                const vazia = v.maquinas.length === 0
                const total = v.maquinas.reduce((s, m) => s + (m.quantidade ?? 0), 0)
                return (
                  <div key={v.id} onClick={() => onAbrirCaixa(v.id)} title="Clique para ver, guardar, tirar ou definir o mínimo"
                    className={`group relative cursor-pointer rounded-lg border px-2 py-1.5 text-xs min-h-[62px] ${falta ? 'border-red-700 bg-red-950/50' : vazia ? 'border-dashed border-green-800/70 bg-dark-900' : 'border-blue-800 bg-blue-950/50'} hover:border-gold-500/70`}>
                    <div className="flex items-center gap-1 text-[11px] text-dark-400">
                      C{pad2(v.posicao)}
                      {vazia && (
                        <button onClick={(e) => { e.stopPropagation(); onExcluirCaixa(v) }} className="ml-auto opacity-0 group-hover:opacity-100 text-dark-500 hover:text-red-400" title="Excluir caixa vazia"><Trash2 size={11} /></button>
                      )}
                    </div>
                    {vazia ? (
                      <p className="text-green-500 text-[11px]">livre</p>
                    ) : (
                      <>
                        <p className="font-semibold text-dark-100 truncate" title={v.maquinas.map((m) => `${m.numeroSerie} ${m.modelo ?? ''}`).join('\n')}>{v.maquinas[0].numeroSerie}{v.maquinas.length > 1 ? ` +${v.maquinas.length - 1}` : ''}</p>
                        <p className="text-[11px] text-dark-300">{v.maquinas.some((m) => m.quantidade != null) ? `${num(total)} un.` : '—'}</p>
                      </>
                    )}
                    {v.minimo != null && <p className={`text-[10px] ${falta ? 'text-red-300 font-semibold' : 'text-dark-500'}`}>mín. {num(v.minimo)}{falta ? ' · repor' : ''}</p>}
                  </div>
                )
              })}
              {caixas.length === 0 && <p className="col-span-full text-xs text-dark-500 italic">Nenhuma caixa neste nível ainda</p>}
            </div>
            <div className="flex items-center gap-2">
              <input type="number" min={1} className="w-20 rounded-lg border border-dark-600 bg-dark-900 px-2 py-1 text-xs text-dark-200" placeholder="Qtd." value={qtd[nivel] ?? ''} onChange={(e) => setQtd((p) => ({ ...p, [nivel]: e.target.value }))} />
              <button onClick={() => { criarMut.mutate({ portaPalletId: rack.id, andar: nivel, quantidade: Math.max(1, Number(qtd[nivel]) || 1), capacidade: 1 }); setQtd((p) => ({ ...p, [nivel]: '' })) }}
                className="flex items-center gap-1 rounded-lg border border-gold-700/50 px-2.5 py-1 text-xs font-semibold text-gold-400 hover:bg-gold-900/20">
                <Plus size={12} /> Adicionar caixa(s)
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// Dentro da caixa aberta (ModalVagaPecas): mínimo e reposição.
export function MinimoCaixa({ vaga, rackCodigo }: { vaga: Vaga; rackCodigo: string }) {
  const utils = trpc.useUtils()
  const codigo = codigoLocal(rackCodigo, vaga.andar, vaga.posicao, null, 'estante')
  const [editando, setEditando] = useState(false)
  const [item, setItem] = useState(vaga.itemMinimo ?? vaga.maquinas[0]?.numeroSerie ?? '')
  const [minimo, setMinimo] = useState(vaga.minimo != null ? String(vaga.minimo) : '')
  const [repondo, setRepondo] = useState(false)
  const salvar = trpc.estoque.definirMinimo.useMutation({
    onSuccess: (_r, v) => { toast.success(v.minimo ? 'Mínimo salvo' : 'Mínimo tirado'); setEditando(false); utils.estoque.invalidate() },
    onError: (e) => toast.error(e.message),
  })
  const falta = faltaNaCaixa(vaga)
  const itensNaCaixa = [...new Set(vaga.maquinas.map((m) => m.numeroSerie))]
  return (
    <div className={`rounded-lg border p-3 space-y-2 ${falta ? 'border-red-700 bg-red-950/30' : 'border-dark-600'}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-dark-100">Mínimo da caixa</p>
        {!editando && <button onClick={() => setEditando(true)} className="text-xs text-gold-400 hover:text-gold-300">{vaga.minimo != null ? 'Mudar' : 'Definir mínimo'}</button>}
      </div>
      {!editando && (vaga.minimo != null
        ? <p className="text-xs text-dark-300">{vaga.itemMinimo}: mínimo <b>{num(vaga.minimo)}</b> un.{falta ? <span className="text-red-300"> · tem {num(falta.atual)} — abaixo do mínimo</span> : ' · ok'}</p>
        : <p className="text-xs text-dark-500">Sem mínimo. Com mínimo, a caixa fica vermelha quando baixar dele e aparece no relatório para repor.</p>)}
      {editando && (
        <div className="space-y-2">
          {itensNaCaixa.length > 1 || (vaga.itemMinimo && !itensNaCaixa.includes(vaga.itemMinimo))
            ? <Select label="Item" value={item} onChange={(e) => setItem(e.target.value)} options={[...new Set([...itensNaCaixa, ...(vaga.itemMinimo ? [vaga.itemMinimo] : [])])].map((c) => ({ value: c, label: c }))} />
            : <Input label="Item (código do SAP)" value={item} onChange={(e) => setItem(e.target.value.toUpperCase())} placeholder="Guarde o item primeiro ou digite o código" />}
          <Input label="Mínimo (unidades)" type="number" min={0} value={minimo} onChange={(e) => setMinimo(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setEditando(false)}>Cancelar</Button>
            {vaga.minimo != null && <Button size="sm" variant="secondary" loading={salvar.isPending} onClick={() => salvar.mutate({ vagaId: vaga.id, itemCodigo: null, minimo: null })}>Tirar mínimo</Button>}
            <Button size="sm" className="flex-1" disabled={!item.trim() || !(Number(minimo) > 0)} loading={salvar.isPending} onClick={() => salvar.mutate({ vagaId: vaga.id, itemCodigo: item.trim(), minimo: Number(minimo) })}>Salvar</Button>
          </div>
        </div>
      )}
      {falta && !editando && (repondo
        ? <ReporCaixa vagaId={vaga.id} codigo={codigo} item={falta.item} atual={falta.atual} minimo={falta.minimo} onPronto={() => setRepondo(false)} />
        : <Button size="sm" className="w-full" onClick={() => setRepondo(true)}>Repor do porta-pallet</Button>)}
    </div>
  )
}

// Reposição = pedido de mudança do palete de reserva pra caixa.
function ReporCaixa({ vagaId, codigo, item, atual, minimo, onPronto }: { vagaId: number; codigo: string; item: string; atual: number; minimo: number; onPronto: () => void }) {
  const utils = trpc.useUtils()
  const { data: ficha, isLoading } = trpc.estoqueMov.fichaPeca.useQuery({ itemCodigo: item })
  const reservas = (ficha?.posicoes ?? []).filter((p) => p.vagaId !== vagaId)
  const [origemId, setOrigemId] = useState<number | null>(null)
  const origem = reservas.find((r) => r.id === origemId) ?? reservas[0] ?? null
  // Sugestão: encher até o dobro do mínimo (sem passar do que tem na reserva).
  const sugestao = Math.max(1, Math.round(minimo * 2 - atual))
  const [qtd, setQtd] = useState('')
  const q = qtd === '' ? Math.min(sugestao, origem?.quantidade ?? sugestao) : Number(qtd)
  const criar = trpc.estoqueMov.criarPedido.useMutation({
    onSuccess: (_r, v) => { toast.success(v.jaFeito ? 'Reposição registrada' : 'Pedido de reposição criado — aparece em Pedidos de mudança'); utils.estoque.invalidate(); utils.estoqueMov.invalidate(); onPronto() },
    onError: (e) => toast.error(e.message),
  })
  if (isLoading) return <p className="text-xs text-dark-400">Procurando onde tem {item}...</p>
  if (!origem) return <p className="text-xs text-amber-300">{item} não está guardado em nenhum porta-pallet. Guarde a reserva primeiro (Peças em Estoque → Guardar) ou reponha direto pelo Guardar desta caixa.</p>
  const invalida = !(q > 0) || (origem.quantidade != null && q > origem.quantidade)
  const enviar = (jaFeito: boolean) => criar.mutate({ tipo: 'mover', pecaId: origem.id, destinoVagaId: vagaId, destinoPallet: 1, quantidade: q, motivo: `Reposição da caixa ${codigo}`, jaFeito })
  return (
    <div className="space-y-2 rounded-lg border border-gold-700/50 p-2">
      <div className="flex items-center justify-between"><p className="text-xs font-semibold text-gold-300">Repor {codigo}</p><button onClick={onPronto} className="text-dark-400 hover:text-dark-200"><X size={14} /></button></div>
      <Select label="Tirar de" value={String(origem.id)} onChange={(e) => setOrigemId(Number(e.target.value))} options={reservas.map((r) => ({ value: String(r.id), label: `${r.codigo}${r.quantidade != null ? ` · ${num(r.quantidade)} un.` : ''}` }))} />
      <Input label={`Quantidade (sugestão: ${num(Math.min(sugestao, origem.quantidade ?? sugestao))} — até o dobro do mínimo)`} type="number" min={1} value={qtd === '' ? String(q) : qtd} onChange={(e) => setQtd(e.target.value)} />
      {invalida && <p className="text-xs text-red-400">Quantidade inválida{origem.quantidade != null ? ` (no palete tem ${num(origem.quantidade)})` : ''}.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="secondary" disabled={invalida} loading={criar.isPending && !criar.variables?.jaFeito} onClick={() => enviar(false)}><ClipboardList size={13} className="mr-1" />Criar pedido</Button>
        <Button size="sm" disabled={invalida} loading={criar.isPending && !!criar.variables?.jaFeito} onClick={() => enviar(true)}><Check size={13} className="mr-1" />Já fiz</Button>
      </div>
    </div>
  )
}

// ── Guia de uso (João, 2026-12-16: "coloca um guia") ─────────────────
type Passo = { t: string; d: string[] }
const GUIA_PECAS: { titulo: string; passos: Passo[] }[] = [
  {
    titulo: '1. Montar o almoxarifado (o gestor faz uma vez)',
    passos: [
      { t: 'Porta-pallet', d: ['Aba Porta-Pallets e Estantes → "+ Porta-pallet".', 'Dê o código (ex.: A) e o número de andares.', 'Em cada andar, digite a quantidade e clique "Adicionar vaga(s)". Cada vaga tem 2 paletes (P1 e P2).', 'Os porta-pallets PP01, PP02… vêm sozinhos dos endereços do SAP — não precisa criar.'] },
      { t: 'Estante (itens pequenos)', d: ['Clique "+ Estante". O código já vem sugerido (E01, E02…).', 'Diga quantos níveis (prateleiras) e quantas caixas por nível. O sistema cria todas as caixas: E01-1-C01, E01-1-C02…', 'Nível 1 é o de baixo; caixa C01 é a da esquerda — igual à etiqueta que vai na caixa.', 'Nível com mais ou menos caixas: use "Adicionar caixa(s)" no nível, ou passe o mouse numa caixa vazia e clique na lixeira.'] },
      { t: 'Desenho do galpão (Visão 3D)', d: ['Aba Visão 3D → "Organizar planta".', 'Arraste cada porta-pallet e estante até o lugar dele; "Girar 90°" vira. Salve a planta.'] },
      { t: 'Catálogo de Itens', d: ['Para itens que dividem o palete: diga quantos lotes cabem num palete. Na estante isso não conta — a caixa aceita o que couber.'] },
    ],
  },
  {
    titulo: '2. Guardar e tirar (dia a dia)',
    passos: [
      { t: 'Guardar', d: ['Peças em Estoque → no item, "Guardar" → escolha o porta-pallet ou a estante → a vaga ou caixa → a quantidade exata que vai ali.', 'Se não coube tudo, o resto continua em "Falta guardar" — guarde na posição do lado.', 'Outro jeito: abra a vaga ou a caixa (clicando nela) e busque o item.'] },
      { t: 'Tirar ou mudar a quantidade', d: ['Abra a vaga ou caixa → "Tirar" tira o item todo; ou mude a quantidade e "Salvar quantidade".', 'Tudo fica no histórico do item, com quem fez e quando.'] },
    ],
  },
  {
    titulo: '3. Mínimo da caixa e reposição',
    passos: [
      { t: 'Definir o mínimo', d: ['Abra a caixa da estante → "Definir mínimo" → item e quantidade mínima.', 'Quando a caixa baixar do mínimo, ela fica vermelha na estante, no 3D e no relatório.'] },
      { t: 'Repor', d: ['Na caixa vermelha → "Repor do porta-pallet" → escolha de qual palete sai e a quantidade (o sistema sugere encher até o dobro do mínimo).', '"Criar pedido" manda para alguém fazer (aba Pedidos de mudança). "Já fiz" registra na hora.'] },
    ],
  },
  {
    titulo: '4. Pedido de mudança (opcional)',
    passos: [
      { t: 'Pedir', d: ['Na ficha do item (clique no código) → em cada posição, "Mover" ou "Retirar" → quantidade e destino.', '"Criar pedido" fica pendente; "Já fiz" faz e registra na hora. Não é obrigatório: guardar e tirar direto continua valendo.'] },
      { t: 'Fazer', d: ['Aba Pedidos de mudança → quem fez a mudança clica "Feito". Só aí o sistema muda o item de lugar.', 'Se não vai ser feito, "Cancelar".'] },
    ],
  },
  {
    titulo: '5. Acompanhar',
    passos: [
      { t: 'Relatórios', d: ['Escolha o período: entradas, saídas, pedidos e quem movimentou.', 'Alertas: falta guardar, prateleira com mais que o SAP, item espalhado, parado há 90 dias e caixas abaixo do mínimo.', 'Ocupação de cada porta-pallet e estante, e "Exportar" para planilha.'] },
      { t: 'Rotina sugerida', d: ['Começo do dia: aba Pedidos de mudança (o número amarelo mostra os pendentes).', 'Uma vez por dia: Relatórios → alerta "Caixas da estante abaixo do mínimo" e "Falta guardar".'] },
    ],
  },
]
const GUIA_MAQUINAS: { titulo: string; passos: Passo[] }[] = [
  {
    titulo: '1. Montar o almoxarifado (o gestor faz uma vez)',
    passos: [
      { t: 'Porta-pallet', d: ['Aba Porta-Pallets → "Novo Porta-Pallet" → código e andares.', 'Em cada andar, "Adicionar vaga(s)". Cada vaga tem 2 paletes (P1 e P2).'] },
      { t: 'Catálogo de Modelos', d: ['Cadastre os modelos para preencher o cadastro de máquina mais rápido.'] },
      { t: 'Visão 3D', d: ['"Organizar planta": arraste e gire cada porta-pallet até ficar igual ao galpão e salve.'] },
    ],
  },
  {
    titulo: '2. Guardar máquina',
    passos: [
      { t: 'Cadastrar', d: ['Máquinas em Estoque → "Nova Máquina" (série, modelo, porte).'] },
      { t: 'Pôr na vaga', d: ['Porta-Pallets → clique na vaga → "Adicionar produto" no palete → busque a máquina.', 'Grande ocupa a vaga inteira; média ocupa 1 palete; pequenas dividem o palete.'] },
      { t: 'Saída', d: ['Máquina vinculada a pedido fica "Reservada" até a coleta; a vaga só libera quando ela sai de verdade.'] },
    ],
  },
  {
    titulo: '3. Pedido de mudança e relatórios',
    passos: [
      { t: 'Pedido de mudança', d: ['Na ficha da máquina (clique na série) → Mover ou Retirar → "Criar pedido" ou "Já fiz".', 'Aba Pedidos de mudança: quem fez clica "Feito".'] },
      { t: 'Relatórios', d: ['Movimentos do período, alertas (sem lugar, reservadas, paradas) e espaço livre.'] },
    ],
  },
]

export function GuiaAlmoxarifado({ modo, onClose }: { modo: 'pecas' | 'maquinas' | null; onClose: () => void }) {
  const secoes = modo === 'maquinas' ? GUIA_MAQUINAS : GUIA_PECAS
  return (
    <Modal open onClose={onClose} title="Guia do almoxarifado" size="lg">
      <div className="p-5 space-y-5 overflow-y-auto">
        {modo !== 'maquinas' && (
          <div className="rounded-xl border border-dark-600 bg-dark-900 p-3 text-sm text-dark-300">
            <p className="font-semibold text-dark-100 mb-1">Como ler o endereço</p>
            <p><b className="text-gold-400">A-1-01-P1</b> = porta-pallet A, andar 1, vaga 01, palete 1. <b className="text-gold-400">PP01-01-01</b> = endereço do SAP.</p>
            <p><b className="text-gold-400">E01-3-C04</b> = estante E01, nível 3 (de baixo para cima), caixa 04 (da esquerda).</p>
            <p className="mt-1 text-xs text-dark-400">Palete no porta-pallet é a reserva (caixa fechada); a caixa da estante é de onde se pega a unidade.</p>
          </div>
        )}
        {secoes.map((s) => (
          <section key={s.titulo}>
            <h3 className="text-base font-bold text-gold-400 mb-2">{s.titulo}</h3>
            <div className="space-y-3">
              {s.passos.map((p) => (
                <div key={p.t}>
                  <p className="text-sm font-semibold text-dark-100">{p.t}</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-dark-300">
                    {p.d.map((x) => <li key={x}>{x}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  )
}

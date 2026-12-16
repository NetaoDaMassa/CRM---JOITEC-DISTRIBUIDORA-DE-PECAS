import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Lock, Search, X } from 'lucide-react'
import Select from './ui/Select'
import Button from './ui/Button'
import { Input, Textarea } from './ui/Input'
import { trpc } from '../lib/trpc'
import { PREFIXO_NAO_COMPRAMOS, erroNaoCompramos, itensDoMotivo, itensEmLinha, juntarItens, textoFalaDeFalta, DICA_CATEGORIA_PERDA, MIN_CARACTERES_MOTIVO, OPCOES_CATEGORIA_PERDA, ROTULO_CATEGORIA_PERDA, erroMotivoPerda, type CategoriaPerda } from '../lib/motivosPerda'

export interface MotivoPerdaValor {
  categoria: string
  observacao: string
  concorrente: string
  item: string
}

export const MOTIVO_PERDA_VAZIO: MotivoPerdaValor = { categoria: '', observacao: '', concorrente: '', item: '' }

export function erroDoMotivo(v: MotivoPerdaValor): string | null {
  return erroMotivoPerda(v.categoria, v.observacao, v.concorrente, v.item)
}

// Campos do motivo de perda (Kanban → Perdido, Cancelar pedido → Perdido e
// reclassificação dos perdidos de novembro). Regra em lib/motivosPerda.ts.
export default function MotivoPerdaCampos({ valor, onChange }: { valor: MotivoPerdaValor; onChange: (patch: Partial<MotivoPerdaValor>) => void }) {
  const cat = valor.categoria as CategoriaPerda | ''
  const itemObrigatorio = cat === 'falta_peca' || cat === 'prazo_entrega' || (!!cat && cat !== 'cadastro_errado' && textoFalaDeFalta(valor.observacao))
  const tam = valor.observacao.trim().length
  const erro = cat && tam > 0 ? erroDoMotivo(valor) : null
  const minimo = cat === 'cadastro_errado' ? 15 : MIN_CARACTERES_MOTIVO
  return (
    <div className="space-y-3">
      <div>
        <Select label="Por que perdeu? — obrigatório" value={valor.categoria} onChange={(e) => onChange({ categoria: e.target.value })} placeholder="Selecione..." options={OPCOES_CATEGORIA_PERDA} />
        {cat && <p className="text-[11px] text-dark-400 mt-1">{DICA_CATEGORIA_PERDA[cat]}</p>}
      </div>
      {cat === 'preco_concorrente' && (
        <Input label="Perdeu pra quem? — obrigatório" value={valor.concorrente} onChange={(e) => onChange({ concorrente: e.target.value })} placeholder="Ex: Mercado Livre, Top Fusion, Conectfit, site do fabricante..." />
      )}
      {cat && cat !== 'cadastro_errado' && (
        <ItemDoEstoque
          label={itemObrigatorio ? 'Qual peça/item faltou? — obrigatório (se foram várias, adicione todas)' : 'Peça/item (se tiver)'}
          value={valor.item}
          onChange={(item) => onChange({ item })}
        />
      )}
      <div>
        <Textarea
          label="Explique o que aconteceu — obrigatório"
          rows={3}
          value={valor.observacao}
          onChange={(e) => onChange({ observacao: e.target.value })}
          placeholder="O que o cliente disse? Com quem fechou? Quantas vezes tentou contato? Qual item faltou? Não vale só 'sem retorno' ou 'não fechou'."
        />
        <div className="flex justify-between gap-2 mt-1 text-[11px]">
          <span className={erro ? 'text-red-400' : 'text-dark-500'}>{erro ?? ' '}</span>
          <span className={tam >= minimo ? 'text-green-400 shrink-0' : 'text-dark-500 shrink-0'}>
            {tam}/{minimo}
          </span>
        </div>
      </div>
    </div>
  )
}

// Item do motivo de perda (João, 2026-12-02; vários itens 2026-12-16): o
// vendedor busca e escolhe do catálogo do SAP (código, código antigo ou
// nome), quantos itens precisar. "Não compramos" só aparece quando a busca
// não acha nada no SAP, e pede nome + medida/modelo. Um item por linha.
function ItemDoEstoque({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [busca, setBusca] = useState('')
  const [q, setQ] = useState('')
  const [aberto, setAberto] = useState(false)
  const caixa = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const t = setTimeout(() => setQ(busca.trim()), 250)
    return () => clearTimeout(t)
  }, [busca])
  useEffect(() => {
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [])
  const { data: itens, isFetching } = trpc.motivosPerda.buscarItens.useQuery({ q }, { enabled: q.length >= 2 })
  const escolhidos = itensDoMotivo(value)
  const adicionar = (it: string) => {
    if (!escolhidos.includes(it)) onChange(juntarItens([...escolhidos, it]))
    setBusca('')
    setQ('')
    setAberto(false)
  }
  const tirar = (it: string) => onChange(juntarItens(escolhidos.filter((x) => x !== it)))
  // Só oferece "Não compramos" depois que a busca terminou sem achar nada.
  const buscaPronta = q === busca.trim() && !isFetching && itens !== undefined
  const semResultado = buscaPronta && itens.length === 0
  const erroNc = semResultado && busca.trim().length >= 3 ? erroNaoCompramos(busca.trim()) : null

  return (
    <div ref={caixa} className="relative">
      <p className="text-sm text-dark-200 font-medium mb-1">{label}</p>
      {escolhidos.length > 0 && (
        <div className="space-y-1 mb-2">
          {escolhidos.map((it) => (
            <div key={it} className="flex items-center gap-2 rounded-lg border border-dark-600 bg-dark-800 px-3 py-1.5">
              <span className="text-sm text-dark-100 flex-1">{it}</span>
              <button type="button" className="text-dark-400 hover:text-red-400" title="Tirar item" onClick={() => tirar(it)}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-dark-500" />
        <input
          className="w-full rounded-lg border border-dark-600 bg-dark-800 pl-8 pr-3 py-2 text-sm text-dark-100 placeholder-dark-400 focus:outline-none focus:border-gold-600 focus:ring-1 focus:ring-gold-600/30"
          value={busca}
          onChange={(e) => { setBusca(e.target.value); setAberto(true) }}
          onFocus={() => setAberto(true)}
          placeholder={escolhidos.length ? '+ Adicionar outro item que faltou (código ou nome)' : 'Digite o código ou o nome do item (ex: filtro coalescente, POD05...)'}
        />
      </div>
      {aberto && busca.trim().length >= 2 && (
        <div className="absolute z-50 mt-1 w-full max-h-64 overflow-y-auto rounded-lg border border-dark-600 bg-dark-900 shadow-xl">
          {!buscaPronta && <p className="px-3 py-2 text-xs text-dark-400">Buscando...</p>}
          {buscaPronta && itens.map((i) => (
            <button
              type="button"
              key={i.codigo}
              className="w-full text-left px-3 py-2 hover:bg-dark-700 border-b border-dark-800 last:border-0"
              onClick={() => adicionar(`${i.codigo} — ${i.nome}`)}
            >
              <span className="text-sm text-dark-100">{i.nome}</span>
              <span className="block text-[11px] text-dark-400">
                {i.codigo}
                {i.codigoAntigo ? ` · antigo ${i.codigoAntigo}` : ''} ·{' '}
                <span className={(i.estoque ?? 0) > 0 ? 'text-green-400' : 'text-red-400'}>estoque {Math.max(0, Math.round(i.estoque ?? 0))}</span>
              </span>
            </button>
          ))}
          {semResultado && <p className="px-3 py-2 text-xs text-dark-400">Nenhum item do SAP com esse nome/código. Tente outra palavra ou o código.</p>}
          {semResultado && busca.trim().length >= 3 && (erroNc ? (
            <p className="px-3 py-2 text-xs text-amber-400">{erroNc}</p>
          ) : (
            <button type="button" className="w-full text-left px-3 py-2 text-xs text-gold-400 hover:bg-dark-700" onClick={() => adicionar(PREFIXO_NAO_COMPRAMOS + busca.trim())}>
              Não compramos esse item (não existe no SAP) — usar: “{busca.trim()}”
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Perdido com motivo já registrado (João, 2026-11-27): o texto fica travado,
// o vendedor só acrescenta informação — com nome e data, sem apagar o que
// estava. Mostra também o que o setor/gerente comentou.
export function MotivoPerdaTravado({
  funilMensalId,
  categoria,
  observacao,
  item,
  concorrente,
}: {
  funilMensalId: number
  categoria: string | null
  observacao: string | null
  item: string | null
  concorrente: string | null
}) {
  const utils = trpc.useUtils()
  const { data: comentarios } = trpc.motivosPerda.doCard.useQuery({ id: funilMensalId })
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState('')
  const mut = trpc.motivosPerda.complementar.useMutation({
    onSuccess() {
      setTexto('')
      setAberto(false)
      toast.success('Informação adicionada ao motivo da perda.')
      utils.motivosPerda.doCard.invalidate({ id: funilMensalId })
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="rounded-lg border border-dark-600 bg-dark-900/60 p-3 space-y-2">
      <p className="text-xs text-dark-400 flex items-center gap-1.5">
        <Lock size={12} /> Motivo da perda já registrado — não pode ser alterado, só acrescentado.
      </p>
      <p className="text-sm text-dark-100">
        <b>{categoria ? ROTULO_CATEGORIA_PERDA[categoria] ?? categoria : 'Sem categoria'}</b>
        {concorrente && <span className="text-dark-300"> · Perdeu pra: {concorrente}</span>}
        {item && <span className="text-dark-300"> · Item: {itensEmLinha(item)}</span>}
      </p>
      <p className="text-sm text-dark-200 whitespace-pre-line">{observacao}</p>
      {(comentarios ?? []).map((c) => (
        <p key={c.id} className="text-xs text-dark-300 border-t border-dark-700 pt-1.5">
          <b className="text-dark-100">{c.tipo === 'complemento' ? `➕ ${c.autor} acrescentou` : `💬 ${c.autor}`}</b>{' '}
          <span className="text-dark-500">{new Date(c.createdAt.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>: {c.texto}
        </p>
      ))}
      {aberto ? (
        <div className="space-y-2">
          <Textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="O que mudou ou o que faltou dizer? Ex: cliente ligou de novo e disse que já comprou na concorrência." />
          <div className="flex gap-2 justify-end">
            <Button size="sm" variant="secondary" onClick={() => setAberto(false)}>
              Cancelar
            </Button>
            <Button size="sm" loading={mut.isPending} disabled={texto.trim().length < 10} onClick={() => mut.mutate({ id: funilMensalId, texto })}>
              Adicionar
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setAberto(true)}>
          ➕ Adicionar informação
        </Button>
      )}
    </div>
  )
}

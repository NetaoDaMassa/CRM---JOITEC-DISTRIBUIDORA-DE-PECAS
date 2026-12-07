import { useState } from 'react'
import toast from 'react-hot-toast'
import { Trash2 } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import Button from '../ui/Button'
import { Input } from '../ui/Input'
import Select from '../ui/Select'
import PessoaSelect from './PessoaSelect'
import { PRIORIDADES, infoPrioridade } from './prioridade'

const DIAS = ['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta']
function quando(r: { frequencia: string; diaSemana: number | null; diaMes: number | null }) {
  if (r.frequencia === 'diaria') return 'Todo dia útil'
  if (r.frequencia === 'semanal') return `Toda ${DIAS[r.diaSemana ?? 1].toLowerCase()}`
  return r.diaMes === 31 ? 'Todo último dia do mês' : `Todo dia ${r.diaMes} do mês`
}

function StatusHoje({ s }: { s: string }) {
  if (s === 'feito') return <span className="text-green-400">✅ Feita</span>
  if (s === 'pendente') return <span className="text-amber-300">⏳ Pendente</span>
  if (s === 'nao_gerado') return <span className="text-dark-400">Ainda não abriu</span>
  return <span className="text-dark-500">Não é dia</span>
}

// Rotinas = a tabela "Modelo de controle de atividades" da Jéssica. Cada
// rotina vira um cartão sozinha no dia certo, já com responsável e prazo.
// Líder cria pra qualquer um e acompanha; a pessoa cria as dela.
export default function Rotinas({ quadroId, onAbrir }: { quadroId: number; onAbrir?: (id: number) => void }) {
  const utils = trpc.useUtils()
  const { data } = trpc.demandas.rotinas.listar.useQuery({ quadroId })
  const rotinas = data?.rotinas
  const lider = !!data?.lider
  const vazio = { id: undefined as number | undefined, titulo: '', responsavelId: null as number | null, frequencia: 'diaria' as 'diaria' | 'semanal' | 'mensal', diaSemana: 1, diaMes: 1, prioridade: 'normal' as any }
  const [f, setF] = useState(vazio)
  const salvar = trpc.demandas.rotinas.salvar.useMutation({
    onSuccess: () => {
      toast.success('Rotina salva — o cartão aparece sozinho no dia certo')
      setF(vazio)
      utils.demandas.rotinas.listar.invalidate()
      utils.demandas.listar.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  const excluir = trpc.demandas.rotinas.excluir.useMutation({ onSuccess: () => utils.demandas.rotinas.listar.invalidate(), onError: (e) => toast.error(e.message) })

  return (
    <div className="space-y-4 max-w-4xl">
      <p className="text-sm text-dark-400">
        Atividades que se repetem (ex.: conferência bancária todo dia, programação de pagamentos toda semana). O CRM cria o cartão sozinho no dia, com responsável, prioridade e prazo.{' '}
        {lider
          ? 'Como líder, você cria rotinas pra qualquer pessoa e vê aqui se cada uma está sendo feita.'
          : 'Aqui aparecem as suas rotinas: as que o seu líder criou pra você e as que você mesmo criou.'}
      </p>
      <div className="overflow-x-auto bg-dark-800 border border-dark-600 rounded-2xl">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-dark-400 border-b border-dark-700">
              <th className="p-3">Atividade</th>
              <th className="p-3">Responsável</th>
              <th className="p-3">Quando</th>
              <th className="p-3">Prioridade</th>
              <th className="p-3">Hoje</th>
              <th className="p-3" title="Nos últimos 30 dias">Está sendo feita?</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {(rotinas ?? []).length === 0 && (
              <tr>
                <td colSpan={7} className="p-3 text-dark-500 text-xs">
                  Nenhuma rotina ainda.
                </td>
              </tr>
            )}
            {(rotinas ?? []).map((r) => (
              <tr key={r.id} className="border-b border-dark-700/60 last:border-0">
                <td className="p-3 text-dark-100">{r.titulo}</td>
                <td className="p-3 text-dark-300">
                  {r.responsavel?.name ?? <span className="text-amber-400">Definir</span>}
                  {r.criadoPor && r.criadoPorId !== r.responsavelId && <div className="text-[10px] text-dark-500">criada por {r.criadoPor.name.split(' ')[0]}</div>}
                </td>
                <td className="p-3 text-dark-300">{quando(r)}</td>
                <td className="p-3">
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${infoPrioridade(r.prioridade).chip}`}>{infoPrioridade(r.prioridade).label}</span>
                </td>
                <td className="p-3 text-xs whitespace-nowrap">
                  {!r.ativo ? (
                    <span className="text-dark-500">Pausada</span>
                  ) : r.cartaoHojeId && onAbrir ? (
                    <button onClick={() => onAbrir(r.cartaoHojeId!)} className="hover:underline">
                      <StatusHoje s={r.hoje} />
                    </button>
                  ) : (
                    <StatusHoje s={r.hoje} />
                  )}
                </td>
                <td className="p-3 text-xs whitespace-nowrap">
                  {r.esperadas === 0 ? (
                    <span className="text-dark-500">Começou agora</span>
                  ) : (
                    (() => {
                      const pct = Math.round((r.feitas / r.esperadas) * 100)
                      const cor = pct >= 90 ? 'text-green-400' : pct >= 60 ? 'text-amber-300' : 'text-red-400'
                      return (
                        <span title={`${r.feitas} de ${r.esperadas} vezes nos últimos 30 dias${r.feitasAtrasadas ? ` (${r.feitasAtrasadas} feitas depois do dia)` : ''}`}>
                          <b className={cor}>{pct}%</b> <span className="text-dark-400">· {r.feitas} de {r.esperadas}</span>
                          {r.feitasAtrasadas > 0 && <span className="text-dark-500"> · {r.feitasAtrasadas} com atraso</span>}
                        </span>
                      )
                    })()
                  )}
                </td>
                <td className="p-3 text-right whitespace-nowrap">
                  {r.podeMexer && (
                    <>
                      <button
                        onClick={() => setF({ id: r.id, titulo: r.titulo, responsavelId: r.responsavelId, frequencia: r.frequencia, diaSemana: r.diaSemana ?? 1, diaMes: r.diaMes ?? 1, prioridade: r.prioridade })}
                        className="text-xs text-blue-400 hover:text-blue-300 mr-3"
                      >
                        Editar
                      </button>
                      <button
                        onClick={() => salvar.mutate({ id: r.id, quadroId, titulo: r.titulo, responsavelId: r.responsavelId, frequencia: r.frequencia, diaSemana: r.diaSemana, diaMes: r.diaMes, prioridade: r.prioridade, ativo: !r.ativo })}
                        className="text-xs text-dark-400 hover:text-gold-400 mr-3"
                      >
                        {r.ativo ? 'Pausar' : 'Ativar'}
                      </button>
                      <button onClick={() => excluir.mutate({ id: r.id })} className="text-dark-500 hover:text-red-400 align-middle">
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(
        <div className="bg-dark-800 border border-dark-600 rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-dark-100">{f.id ? 'Editar rotina' : 'Nova rotina'}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input label="Atividade" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} placeholder="Conferência bancária" />
            {lider ? (
              <PessoaSelect label="Responsável" value={f.responsavelId} onChange={(id) => setF({ ...f, responsavelId: id })} vazio="Definir depois" />
            ) : (
              <div className="text-xs text-dark-400 md:pt-7">Responsável: você</div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Select
                label="Repete"
                value={f.frequencia}
                onChange={(e) => setF({ ...f, frequencia: e.target.value as any })}
                options={[
                  { value: 'diaria', label: 'Todo dia útil' },
                  { value: 'semanal', label: 'Toda semana' },
                  { value: 'mensal', label: 'Todo mês' },
                ]}
              />
              {f.frequencia === 'semanal' && (
                <Select label="Dia" value={String(f.diaSemana)} onChange={(e) => setF({ ...f, diaSemana: Number(e.target.value) })} options={[1, 2, 3, 4, 5].map((d) => ({ value: String(d), label: DIAS[d] }))} />
              )}
              {f.frequencia === 'mensal' && (
                <Select
                  label="Dia do mês"
                  value={String(f.diaMes)}
                  onChange={(e) => setF({ ...f, diaMes: Number(e.target.value) })}
                  options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: i + 1 === 31 ? 'Último dia' : String(i + 1) }))}
                />
              )}
            </div>
            <Select label="Prioridade" value={f.prioridade} onChange={(e) => setF({ ...f, prioridade: e.target.value })} options={PRIORIDADES.map((p) => ({ value: p.value, label: p.label }))} />
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() => {
                if (!f.titulo.trim()) return toast.error('Escreva a atividade.')
                salvar.mutate({ id: f.id, quadroId, titulo: f.titulo.trim(), responsavelId: f.responsavelId, frequencia: f.frequencia, diaSemana: f.diaSemana, diaMes: f.diaMes, prioridade: f.prioridade, ativo: true })
              }}
              loading={salvar.isPending}
            >
              {f.id ? 'Salvar' : 'Adicionar rotina'}
            </Button>
            {f.id && (
              <Button variant="secondary" onClick={() => setF(vazio)}>
                Cancelar
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { UserRoundPlus, CheckCircle2, Clock, AlertTriangle } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import { Input } from '../ui/Input'

// Odin Compressores (João, 2026-12-03): no Fechado, o cadastro do cliente é
// completado aqui e vai pro SAP inativo → aprovação da Isa. O código L00001 é
// o pré-cadastro do CNPJ, dado quando a proposta nasceu.

type Endereco = { cep: string; rua: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string }
type Form = {
  pessoa: 'juridica' | 'fisica'
  nome: string
  fantasia: string
  documento: string
  ie: string
  ieIsento: boolean
  grupoTributario: string
  indicadorIE: string
  indicadorConsumidor: string
  dddCelular: string
  celular: string
  email: string
  emailFinanceiro: string
  contatoNome: string
  cobranca: Endereco
  prazoCodigo: number
  listaPreco: number
  observacoes: string
}

const sel = 'w-full rounded-lg bg-dark-900 border border-dark-600 px-3 py-2 text-sm text-dark-100'

export function SeloPreCadastro({ codigoL, codigoSap, status }: { codigoL: string | null; codigoSap?: string | null; status?: string | null }) {
  if (!codigoL && !codigoSap) return null
  const cor = status === 'aprovado' ? 'text-green-300 bg-green-900/25 border-green-700/50' : status === 'aguardando' ? 'text-amber-300 bg-amber-900/25 border-amber-700/50' : status === 'devolvido' ? 'text-red-300 bg-red-900/25 border-red-700/50' : 'text-sky-300 bg-sky-900/25 border-sky-700/50'
  const txt = status === 'aprovado' ? 'cadastro aprovado' : status === 'aguardando' ? 'esperando a Isa' : status === 'devolvido' ? 'devolvido — corrigir' : null
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${cor}`} title="Pré-cadastro do CNPJ (Odin Compressores)">
      {codigoL ?? ''}
      {codigoSap ? ` · ${codigoSap}` : ''}
      {txt ? ` · ${txt}` : ''}
    </span>
  )
}

export default function CompletarCadastroOdin({ propostaId, stage, podeAgir }: { propostaId: number; stage: string; podeAgir: boolean }) {
  const [aberto, setAberto] = useState(false)
  const utils = trpc.useUtils()
  const { data, isLoading } = trpc.preCadastroOdin.doProposta.useQuery({ propostaId }, { retry: false })
  const [f, setF] = useState<Form | null>(null)
  const [cepBusca, setCepBusca] = useState('')
  const cep = trpc.preCadastroOdin.buscarCep.useQuery({ cep: cepBusca }, { enabled: cepBusca.length === 8 })

  useEffect(() => {
    if (!data || f) return
    const s = data.sugestao
    setF({
      pessoa: s.pessoa as 'juridica' | 'fisica',
      nome: s.nome,
      fantasia: s.fantasia,
      documento: s.documento,
      ie: s.ie,
      ieIsento: false,
      grupoTributario: '',
      indicadorIE: '',
      indicadorConsumidor: '0',
      dddCelular: s.dddCelular,
      celular: s.celular,
      email: s.email,
      emailFinanceiro: '',
      contatoNome: '',
      cobranca: { ...s.cobranca },
      prazoCodigo: -1,
      listaPreco: data.opcoes.listas[0]?.v ?? 1,
      observacoes: '',
    })
  }, [data, f])

  useEffect(() => {
    const r = cep.data
    if (!r || !f) return
    setF({ ...f, cobranca: { ...f.cobranca, rua: f.cobranca.rua || r.rua, bairro: f.cobranca.bairro || r.bairro, cidade: r.cidade, uf: r.uf } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cep.data])

  const enviar = trpc.preCadastroOdin.enviar.useMutation({
    onSuccess: (r) => {
      toast.success(`Cadastro enviado! ${r.cardCode} foi para a aprovação da Isa.`, { duration: 6000 })
      setAberto(false)
      utils.preCadastroOdin.doProposta.invalidate({ propostaId })
      utils.preCadastroOdin.codigos.invalidate()
      utils.propostas.obterPorId.invalidate({ id: propostaId })
    },
    onError: (e) => toast.error(e.message, { duration: 9000 }),
  })

  if (isLoading || !data) return null
  const cad = data.cadastro
  const fechado = stage === 'fechado' || stage === 'convertido'
  const podeEnviar = podeAgir && fechado && (!cad || cad.status === 'devolvido') && !(data.codigoSap && !cad)

  const set = <K extends keyof Form>(k: K, v: Form[K]) => f && setF({ ...f, [k]: v })
  const setEnd = (k: keyof Endereco, v: string) => f && setF({ ...f, cobranca: { ...f.cobranca, [k]: v } })

  return (
    <div className="px-6 mt-4">
      <div className="rounded-xl border border-dark-600 bg-dark-900/60 p-3 flex flex-wrap items-center gap-3">
        <div className="text-xs text-dark-300 flex-1 min-w-[200px]">
          <div className="flex items-center gap-2">
            <span className="text-dark-400">Pré-cadastro:</span>
            <SeloPreCadastro codigoL={data.codigoL} codigoSap={data.codigoSap} status={cad?.status} />
            {!data.codigoL && !data.codigoSap && <span className="text-dark-500">sem CNPJ na proposta</span>}
          </div>
          {cad?.status === 'aguardando' && <p className="mt-1 flex items-center gap-1 text-amber-300"><Clock size={12} /> Enviado ao SAP ({cad.cardCode}) — esperando a aprovação da Isa.</p>}
          {cad?.status === 'aprovado' && <p className="mt-1 flex items-center gap-1 text-green-300"><CheckCircle2 size={12} /> Cadastro aprovado ({cad.cardCode}).</p>}
          {cad?.status === 'devolvido' && <p className="mt-1 flex items-center gap-1 text-red-300"><AlertTriangle size={12} /> A Isa devolveu: {cad.motivoDevolucao}</p>}
          {data.codigoSap && !cad && <p className="mt-1 text-green-300">Cliente já tem cadastro no SAP — não precisa completar.</p>}
          {!fechado && !cad && !data.codigoSap && <p className="mt-1 text-dark-500">Quando a proposta for para Fechado, aparece o botão para completar o cadastro.</p>}
        </div>
        {podeEnviar && (
          <button type="button" onClick={() => setAberto(true)} className="rounded-xl bg-gold-500 hover:bg-gold-400 text-dark-900 font-bold px-4 py-3 text-sm flex items-center gap-2 shadow-lg">
            <UserRoundPlus size={18} /> {cad?.status === 'devolvido' ? 'Corrigir cadastro → reenviar para a Isa' : 'Completar cadastro → enviar para aprovação (Isa)'}
          </button>
        )}
      </div>

      <Modal open={aberto} onClose={() => setAberto(false)} title={`Completar cadastro ${data.codigoL ?? ''}`} size="lg">
        {f && (
          <div className="space-y-4 text-sm">
            <p className="text-xs text-dark-400">O cliente vai para o SAP como <b>inativo</b> e a Isa aprova. Dados da Receita já vieram preenchidos — confira.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-dark-400">Tipo</span>
                <select className={sel} value={f.pessoa} onChange={(e) => set('pessoa', e.target.value as Form['pessoa'])}>
                  <option value="juridica">Pessoa jurídica (CNPJ)</option>
                  <option value="fisica">Pessoa física (CPF)</option>
                </select>
              </label>
              <Input label={f.pessoa === 'juridica' ? 'CNPJ' : 'CPF'} value={f.documento} onChange={(e) => set('documento', e.target.value)} />
              <Input label="Razão social / nome" value={f.nome} onChange={(e) => set('nome', e.target.value)} />
              <Input label="Nome fantasia" value={f.fantasia} onChange={(e) => set('fantasia', e.target.value)} />
              {f.pessoa === 'juridica' && (
                <div>
                  <Input label="Inscrição estadual" value={f.ie} disabled={f.ieIsento} onChange={(e) => set('ie', e.target.value)} />
                  <label className="mt-1 flex items-center gap-2 text-xs text-dark-300">
                    <input type="checkbox" checked={f.ieIsento} onChange={(e) => set('ieIsento', e.target.checked)} /> Isento de IE
                  </label>
                </div>
              )}
              <label className="block">
                <span className="text-xs text-dark-400">Grupo tributário</span>
                <select className={sel} value={f.grupoTributario} onChange={(e) => set('grupoTributario', e.target.value)}>
                  <option value="">Escolha…</option>
                  {data.opcoes.gruposTributarios.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-dark-400">Indicador da IE</span>
                <select className={sel} value={f.indicadorIE} onChange={(e) => set('indicadorIE', e.target.value)}>
                  <option value="">Escolha…</option>
                  {data.opcoes.indicadoresIE.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-dark-400">Indicador de op. consumidor</span>
                <select className={sel} value={f.indicadorConsumidor} onChange={(e) => set('indicadorConsumidor', e.target.value)}>
                  {data.opcoes.indicadoresConsumidor.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-[70px_1fr] gap-2">
                <Input label="DDD" value={f.dddCelular} onChange={(e) => set('dddCelular', e.target.value)} />
                <Input label="Celular" value={f.celular} onChange={(e) => set('celular', e.target.value)} />
              </div>
              <Input label="Nome do contato" value={f.contatoNome} onChange={(e) => set('contatoNome', e.target.value)} />
              <Input label="E-mail" value={f.email} onChange={(e) => set('email', e.target.value)} />
              <Input label="E-mail do financeiro" value={f.emailFinanceiro} onChange={(e) => set('emailFinanceiro', e.target.value)} />
            </div>
            <p className="text-xs font-semibold text-dark-300 pt-1">Endereço</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Input label="CEP" value={f.cobranca.cep} onChange={(e) => { setEnd('cep', e.target.value); setCepBusca(e.target.value.replace(/\D/g, '')) }} />
              <div className="col-span-2"><Input label="Rua" value={f.cobranca.rua} onChange={(e) => setEnd('rua', e.target.value)} /></div>
              <Input label="Número (SN se não tiver)" value={f.cobranca.numero} onChange={(e) => setEnd('numero', e.target.value)} />
              <Input label="Complemento" value={f.cobranca.complemento} onChange={(e) => setEnd('complemento', e.target.value)} />
              <Input label="Bairro" value={f.cobranca.bairro} onChange={(e) => setEnd('bairro', e.target.value)} />
              <Input label="Cidade" value={f.cobranca.cidade} onChange={(e) => setEnd('cidade', e.target.value)} />
              <Input label="UF" value={f.cobranca.uf} onChange={(e) => setEnd('uf', e.target.value.toUpperCase().slice(0, 2))} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-dark-400">Condição de pagamento</span>
                <select className={sel} value={f.prazoCodigo} onChange={(e) => set('prazoCodigo', Number(e.target.value))}>
                  {data.opcoes.prazos.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-dark-400">Lista de preço</span>
                <select className={sel} value={f.listaPreco} onChange={(e) => set('listaPreco', Number(e.target.value))}>
                  {data.opcoes.listas.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </label>
            </div>
            <Input label="Observação para a Isa (opcional)" value={f.observacoes} onChange={(e) => set('observacoes', e.target.value)} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setAberto(false)}>Cancelar</Button>
              <Button loading={enviar.isPending} onClick={() => enviar.mutate({ propostaId, dados: { ...f, documento: f.documento.replace(/\D/g, '') } })}>
                Enviar para aprovação
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

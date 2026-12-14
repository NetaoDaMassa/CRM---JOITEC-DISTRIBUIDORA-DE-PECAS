import { Fragment, useState } from 'react'
import toast from 'react-hot-toast'
import { Copy, RefreshCw, Settings2, Smartphone, Trash2 } from 'lucide-react'
import { trpc } from '../../lib/trpc'
import { Input } from '../../components/ui/Input'
import Select from '../../components/ui/Select'
import Button from '../../components/ui/Button'

// Beemotik (João, 2026-12-14): a Beemotik lê as conversas de WhatsApp dos
// vendedores e avisa o CRM; cada conversa vira contato confirmado. Aqui (só
// superAdmin): segredo, ligar/desligar, número × vendedor e as conversas que
// chegaram. Servidor: router/beemotik.ts, lib/beemotik.ts.

const ENDERECO = `${window.location.origin}/api/beemotik/webhook`

function dataHoraBr(utc: string | null | undefined) {
  if (!utc) return '—'
  const d = new Date(utc.replace(' ', 'T') + 'Z')
  return Number.isNaN(d.getTime()) ? utc : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function telefone(n: string | null | undefined) {
  if (!n) return '—'
  const d = n.replace(/\D/g, '')
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/)
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n
}

function Configuracao() {
  const utils = trpc.useUtils()
  const { data: st } = trpc.beemotik.status.useQuery()
  const [segredo, setSegredo] = useState('')
  const [ligada, setLigada] = useState<boolean | null>(null)
  const salvar = trpc.beemotik.salvarConfig.useMutation({
    onSuccess: () => {
      toast.success('Salvo')
      setSegredo('')
      setLigada(null)
      utils.beemotik.status.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!st) return <div className="h-32 rounded-2xl bg-dark-800 animate-pulse" />
  const lig = ligada ?? st.ligada

  return (
    <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-4">
      <h2 className="text-sm font-semibold text-dark-100 flex items-center gap-2">
        <Settings2 size={16} /> Configuração <span className="text-xs font-normal text-dark-500">(só superAdmin)</span>
      </h2>
      <div className="space-y-1">
        <p className="text-xs text-dark-400">Endereço para passar à Beemotik (eventos: session.started, session.ended e session.updated)</p>
        <div className="flex items-center gap-2">
          <code className="text-sm bg-dark-900 border border-dark-700 rounded-lg px-3 py-1.5 text-gold-300 break-all">{ENDERECO}</code>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigator.clipboard.writeText(ENDERECO).then(() => toast.success('Endereço copiado'))}
          >
            <Copy size={14} />
          </Button>
        </div>
      </div>
      <Input
        label="Segredo que a Beemotik mandou (começa com whsec_)"
        type="password"
        autoComplete="new-password"
        placeholder={st.segredoConfigurado ? '•••••• (configurado — deixe vazio pra manter)' : 'cole o segredo aqui'}
        value={segredo}
        onChange={(e) => setSegredo(e.target.value)}
      />
      <label className="flex items-start gap-2 text-sm text-dark-200">
        <input type="checkbox" className="mt-1" checked={lig} onChange={(e) => setLigada(e.target.checked)} />
        <span>
          Registrar as conversas como contato confirmado
          <span className="block text-xs text-dark-500">Desligado: o CRM só guarda as conversas aqui embaixo, sem contar na cobertura. Bom pra conferir antes de valer.</span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" loading={salvar.isPending} onClick={() => salvar.mutate({ segredo: segredo || undefined, ligada: lig })}>
          Salvar
        </Button>
        <span className="text-xs text-dark-500">
          Último aviso de conversa: {dataHoraBr(st.ultimoAviso)} · Último aviso de teste: {dataHoraBr(st.ultimoTeste)}
        </span>
      </div>
    </div>
  )
}

function Numeros() {
  const utils = trpc.useUtils()
  const { data } = trpc.beemotik.numeros.useQuery()
  const salvar = trpc.beemotik.salvarNumero.useMutation({
    onSuccess: (r) => {
      toast.success(r.reprocessadas ? `Salvo · ${r.reprocessadas} conversa(s) desse número registrada(s) agora` : 'Salvo')
      utils.beemotik.numeros.invalidate()
      utils.beemotik.conversas.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  const remover = trpc.beemotik.removerNumero.useMutation({
    onSuccess: () => utils.beemotik.numeros.invalidate(),
    onError: (e) => toast.error(e.message),
  })
  const [novo, setNovo] = useState({ numero: '', userId: '' })
  const [filtroNum, setFiltroNum] = useState('')
  const [soSemVendedor, setSoSemVendedor] = useState(false)
  if (!data) return <div className="h-32 rounded-2xl bg-dark-800 animate-pulse" />
  const opcoes = [{ value: '', label: '— sem vendedor —' }, ...data.usuarios.map((u) => ({ value: String(u.id), label: `${u.name} · ${u.empresa}` }))]

  return (
    <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
      <h2 className="text-sm font-semibold text-dark-100">Número de WhatsApp × vendedor</h2>
      <p className="text-xs text-dark-500">
        É assim que o CRM sabe quem conversou. Os números aparecem aqui sozinhos quando chega a primeira conversa; dá pra cadastrar antes também.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-72">
          <Input placeholder="Filtrar por número, vendedor ou empresa" value={filtroNum} onChange={(e) => setFiltroNum(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-dark-300">
          <input type="checkbox" checked={soSemVendedor} onChange={(e) => setSoSemVendedor(e.target.checked)} />
          Só os sem vendedor ({data.numeros.filter((n) => !n.userId).length})
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-dark-400 text-left">
              <th className="py-1.5 pr-3 font-medium">Número</th>
              <th className="py-1.5 pr-3 font-medium">Conversas</th>
              <th className="py-1.5 font-medium">Vendedor no CRM</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.numeros
              .filter((n) => !soSemVendedor || !n.userId)
              .filter((n) => {
                const t = filtroNum.trim().toLowerCase()
                if (!t) return true
                const u = data.usuarios.find((x) => x.id === n.userId)
                const dig = t.replace(/\D/g, '')
                return (dig.length >= 3 && n.numero.includes(dig)) || `${u?.name ?? ''} ${u?.empresa ?? ''}`.toLowerCase().includes(t)
              })
              .map((n) => (
              <tr key={n.numero} className="border-t border-dark-700/70">
                <td className="py-1.5 pr-3 font-mono">
                  {telefone(n.numero)}
                  {!n.userId && <span className="ml-2 text-xs text-amber-300">sem vendedor</span>}
                </td>
                <td className="py-1.5 pr-3 text-dark-300">{n.conversas}</td>
                <td className="py-1.5 w-80">
                  <Select
                    options={opcoes}
                    value={n.userId ? String(n.userId) : ''}
                    onChange={(e) => salvar.mutate({ numero: n.numero, userId: e.target.value ? Number(e.target.value) : null })}
                  />
                </td>
                <td className="py-1.5 pl-2">
                  {!n.conversas && (
                    <button title="Tirar este número" className="text-dark-500 hover:text-red-300" onClick={() => remover.mutate({ numero: n.numero })}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!data.numeros.length && (
              <tr>
                <td colSpan={4} className="py-3 text-dark-400">
                  Nenhum número ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Input label="Adicionar número" placeholder="+55 47 99999-8888" value={novo.numero} onChange={(e) => setNovo({ ...novo, numero: e.target.value })} />
        <div className="w-80">
          <Select label="Vendedor" options={opcoes} value={novo.userId} onChange={(e) => setNovo({ ...novo, userId: e.target.value })} />
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={novo.numero.replace(/\D/g, '').length < 12}
          onClick={() => {
            salvar.mutate({ numero: novo.numero, userId: novo.userId ? Number(novo.userId) : null })
            setNovo({ numero: '', userId: '' })
          }}
        >
          Adicionar
        </Button>
        <span className="text-xs text-dark-500">Com DDI 55 e DDD.</span>
      </div>
    </div>
  )
}

const ONDE: Record<string, { label: string; classe: string }> = {
  card: { label: 'Card do mês', classe: 'text-gold-300' },
  prospeccao: { label: 'Prospecção', classe: 'text-violet-300' },
  lead: { label: 'Lead', classe: 'text-sky-300' },
}

export const TIPO_AGENDA: Record<string, { label: string; classe: string }> = {
  fornecedor: { label: 'Fornecedor', classe: 'text-emerald-300' },
  transportadora: { label: 'Transportadora', classe: 'text-sky-300' },
  interno: { label: 'Contato interno (Grupo Odin)', classe: 'text-violet-300' },
}

// "Não é cliente" (João, 2026-12-14): marca como fornecedor/transportadora/
// interno → vai pra Agenda de contatos e as conversas desse número saem da pendência.
function NaoECliente({ sessaoId, nomeSugerido }: { sessaoId: string; nomeSugerido: string | null }) {
  const utils = trpc.useUtils()
  const [tipo, setTipo] = useState<'' | 'fornecedor' | 'transportadora' | 'interno'>('')
  const [nome, setNome] = useState(nomeSugerido ?? '')
  const [empresa, setEmpresa] = useState('')
  const salvar = trpc.beemotik.classificarContato.useMutation({
    onSuccess: () => {
      toast.success('Salvo na Agenda de contatos')
      utils.beemotik.conversas.invalidate()
      utils.beemotik.minhasConversas.invalidate()
      utils.beemotik.meuResumo.invalidate()
      utils.agendaContatos.listar.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-dark-400">
        Não é cliente? É
        {(['fornecedor', 'transportadora', 'interno'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTipo(tipo === t ? '' : t)}
            className={`px-2.5 py-1 rounded-full border ${tipo === t ? 'border-gold-500 text-gold-300' : 'border-dark-600 text-dark-300'}`}
          >
            {TIPO_AGENDA[t].label}
          </button>
        ))}
      </div>
      {tipo && (
        <form
          className="flex flex-wrap items-end gap-2 max-w-3xl"
          onSubmit={(e) => {
            e.preventDefault()
            salvar.mutate({ sessaoId, tipo, nome, empresa: empresa || undefined })
          }}
        >
          <Input label="Nome da pessoa" value={nome} onChange={(e) => setNome(e.target.value)} />
          <Input
            label={tipo === 'interno' ? 'Empresa / setor' : tipo === 'transportadora' ? 'Transportadora' : 'Fornecedor'}
            placeholder={tipo === 'interno' ? 'ex.: Odin Tubos · Expedição' : 'nome da empresa'}
            value={empresa}
            onChange={(e) => setEmpresa(e.target.value)}
          />
          <Button size="sm" type="submit" loading={salvar.isPending} disabled={nome.trim().length < 2}>
            Salvar na agenda
          </Button>
        </form>
      )}
    </div>
  )
}

function CriarLead({ sessaoId, nomeSugerido }: { sessaoId: string; nomeSugerido: string | null }) {
  const utils = trpc.useUtils()
  const [aberto, setAberto] = useState(false)
  const [nome, setNome] = useState(nomeSugerido ?? '')
  const [empresaId, setEmpresaId] = useState('')
  const { data } = trpc.beemotik.opcoesLead.useQuery({ sessaoId }, { enabled: aberto })
  const criar = trpc.beemotik.criarLead.useMutation({
    onSuccess: (r) => {
      toast.success(r.registrada ? 'Lead criado e a conversa contou como contato.' : 'Lead criado.')
      utils.beemotik.conversas.invalidate()
      utils.beemotik.minhasConversas.invalidate()
      utils.beemotik.meuResumo.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!aberto)
    return (
      <p className="text-xs text-dark-400">
        Não é cliente ainda?{' '}
        <button className="text-gold-300 underline" onClick={() => setAberto(true)}>
          Criar como lead
        </button>
      </p>
    )
  const empresasOp = data?.empresas ?? []
  return (
    <form
      className="flex flex-wrap items-end gap-2 max-w-3xl"
      onSubmit={(e) => {
        e.preventDefault()
        criar.mutate({ sessaoId, nome, empresaId: empresaId ? Number(empresaId) : undefined })
      }}
    >
      <Input label="Nome do lead" placeholder="Nome da pessoa ou empresa" value={nome} onChange={(e) => setNome(e.target.value)} />
      {empresasOp.length > 1 && (
        <div className="w-64">
          <Select label="Empresa" options={empresasOp.map((e) => ({ value: String(e.id), label: e.nome }))} value={empresaId || String(empresasOp[0].id)} onChange={(e) => setEmpresaId(e.target.value)} />
        </div>
      )}
      <Button size="sm" type="submit" loading={criar.isPending} disabled={nome.trim().length < 2}>
        Criar lead
      </Button>
      <button type="button" className="text-xs text-dark-500 underline" onClick={() => setAberto(false)}>
        cancelar
      </button>
    </form>
  )
}

// "Criar prospecção" (João, 2026-12-14): pede o CNPJ/CPF pra conferir que
// esse cliente (e esse telefone) não é de ninguém antes de cadastrar.
const CANAIS = [
  { value: 'google', label: 'Google' },
  { value: 'indicacao', label: 'Indicação' },
  { value: 'redes_sociais', label: 'Redes sociais' },
  { value: 'porta_a_porta', label: 'Porta a porta' },
  { value: 'outro', label: 'Outro (chegou pelo WhatsApp)' },
]
const MOTIVO_DUP: Record<string, string> = { cnpj: 'mesmo CNPJ', codigo: 'mesmo código SAP', nome: 'mesmo nome', telefone: 'mesmo telefone' }

function CriarProspeccao({ sessaoId, nomeSugerido }: { sessaoId: string; nomeSugerido: string | null }) {
  const utils = trpc.useUtils()
  const [aberto, setAberto] = useState(false)
  const vazio = { documento: '', razaoSocial: '', contato: nomeSugerido ?? '', cidade: '', estado: '', email: '', canal: 'outro', obs: '', empresaId: '' }
  const [f, setF] = useState(vazio)
  const set = (p: Partial<typeof vazio>) => setF((x) => ({ ...x, ...p }))
  const { data: ops } = trpc.beemotik.opcoesLead.useQuery({ sessaoId }, { enabled: aberto })
  const verificar = trpc.beemotik.verificarProspect.useMutation({
    onSuccess: (r) => {
      if (r.receita)
        set({
          razaoSocial: r.receita.razaoSocial || f.razaoSocial,
          cidade: r.receita.municipio || f.cidade,
          estado: r.receita.uf || f.estado,
          email: f.email || r.receita.email || '',
        })
    },
    onError: (e) => toast.error(e.message),
  })
  const criar = trpc.beemotik.criarProspect.useMutation({
    onSuccess: (r) => {
      toast.success(`${r.puxouDoBanco ? 'Já existia no Banco de Clientes — foi puxado pra sua prospecção' : 'Prospecção criada'}${r.registrada ? ' e a conversa contou como contato.' : '.'}`)
      setAberto(false)
      setF(vazio)
      verificar.reset()
      utils.beemotik.conversas.invalidate()
      utils.beemotik.minhasConversas.invalidate()
      utils.beemotik.meuResumo.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!aberto)
    return (
      <p className="text-xs text-dark-400">
        É uma empresa nova pra prospectar?{' '}
        <button className="text-gold-300 underline" onClick={() => setAberto(true)}>
          Criar prospecção
        </button>
      </p>
    )
  const empresasOp = ops?.empresas ?? []
  const empresaId = f.empresaId ? Number(f.empresaId) : empresasOp[0]?.id
  const existentes = verificar.data?.existentes ?? []
  const bloqueado = existentes.some((e) => e.aqui && !e.semDono && !e.filial)
  const docOk = [11, 14].includes(f.documento.replace(/\D/g, '').length)
  return (
    <div className="rounded-lg border border-sky-700/40 bg-sky-900/10 p-3 space-y-2 max-w-3xl">
      <p className="text-xs text-sky-200">
        <b>Criar prospecção.</b> Digite o CNPJ (ou CPF) e clique em <b>Conferir</b>: o CRM busca na Receita e confere se esse cliente ou esse telefone já é de alguém no grupo.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {empresasOp.length > 1 && (
          <div className="w-56">
            <Select label="Empresa" options={empresasOp.map((e) => ({ value: String(e.id), label: e.nome }))} value={String(empresaId ?? '')} onChange={(e) => (set({ empresaId: e.target.value }), verificar.reset())} />
          </div>
        )}
        <div className="w-60">
          <Input label="CNPJ ou CPF" placeholder="00.000.000/0000-00" value={f.documento} onChange={(e) => (set({ documento: e.target.value }), verificar.reset())} />
        </div>
        <Button size="sm" variant="secondary" disabled={!docOk} loading={verificar.isPending} onClick={() => verificar.mutate({ sessaoId, documento: f.documento, empresaId })}>
          Conferir
        </Button>
      </div>
      {verificar.data && (
        <div className="space-y-1">
          {existentes.length === 0 ? (
            <div className="text-sm rounded-lg bg-green-500/10 text-green-400 px-3 py-2">Não existe em nenhuma empresa do grupo, nem com esse telefone. Pode cadastrar.</div>
          ) : (
            existentes.map((e) => (
              <div key={e.id} className={`text-sm rounded-lg px-3 py-2 ${e.aqui && !e.semDono && !e.filial ? 'bg-red-500/10 text-red-300' : 'bg-amber-500/10 text-amber-300'}`}>
                <b>{e.empresa}:</b> {e.razaoSocial} — {e.situacao}
                {e.aqui && e.motivos.length > 0 && <span className="opacity-75"> ({e.motivos.map((m) => MOTIVO_DUP[m] ?? m).join(', ')})</span>}
                {e.aqui && e.semDono && ' · ao cadastrar, esse cadastro é puxado pra sua prospecção (sem duplicar).'}
                {e.aqui && e.souEu && ' · já é seu: use "Buscar cliente" e Vincular.'}
              </div>
            ))
          )}
          {verificar.data.receita?.situacao && verificar.data.receita.situacao.toUpperCase() !== 'ATIVA' && (
            <div className="text-sm rounded-lg bg-red-500/10 text-red-300 px-3 py-2">Situação na Receita: {verificar.data.receita.situacao}</div>
          )}
        </div>
      )}
      {verificar.data && !bloqueado && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            criar.mutate({
              sessaoId,
              empresaId,
              documento: f.documento,
              razaoSocial: f.razaoSocial,
              nomeContato: f.contato || undefined,
              canalOrigem: f.canal as 'outro',
              cidade: f.cidade || undefined,
              estado: f.estado || undefined,
              email: f.email || undefined,
              observacao: f.obs || undefined,
            })
          }}
        >
          <Input label="Nome / Razão social" value={f.razaoSocial} onChange={(e) => set({ razaoSocial: e.target.value })} />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <Input label="Contato (pessoa)" value={f.contato} onChange={(e) => set({ contato: e.target.value })} />
            <Input label="Cidade" value={f.cidade} onChange={(e) => set({ cidade: e.target.value })} />
            <Input label="UF" maxLength={2} value={f.estado} onChange={(e) => set({ estado: e.target.value.toUpperCase() })} />
            <Select label="De onde veio" options={CANAIS} value={f.canal} onChange={(e) => set({ canal: e.target.value })} />
          </div>
          <Input label="Observação (como foi a conversa) — opcional" value={f.obs} onChange={(e) => set({ obs: e.target.value })} />
          <div className="flex gap-2 items-center">
            <Button size="sm" type="submit" loading={criar.isPending} disabled={f.razaoSocial.trim().length < 2}>
              Criar prospecção
            </Button>
            <button type="button" className="text-xs text-dark-500 underline" onClick={() => setAberto(false)}>
              cancelar
            </button>
          </div>
        </form>
      )}
      {(!verificar.data || bloqueado) && (
        <button type="button" className="text-xs text-dark-500 underline" onClick={() => setAberto(false)}>
          cancelar
        </button>
      )}
    </div>
  )
}

// Vinculou errado (João, 2026-12-14): desfaz e fica registrado quem, quando,
// de onde saiu e por quê. A conversa volta pra vincular certo.
function CorrigirVinculo({ sessaoId, onde }: { sessaoId: string; onde: string }) {
  const utils = trpc.useUtils()
  const [aberto, setAberto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const desfazer = trpc.beemotik.desfazerVinculo.useMutation({
    onSuccess: (r) => {
      toast.success(`Vínculo com ${r.antes} desfeito e registrado. Agora: ${r.agora}.`)
      setAberto(false)
      setMotivo('')
      utils.beemotik.conversas.invalidate()
      utils.beemotik.minhasConversas.invalidate()
      utils.beemotik.meuResumo.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!aberto)
    return (
      <button type="button" className="mt-2 text-xs text-amber-300 underline" onClick={() => setAberto(true)}>
        Vinculei errado — corrigir
      </button>
    )
  return (
    <div className="mt-2 rounded-lg border border-amber-700/50 bg-amber-900/10 p-3 space-y-2 max-w-2xl">
      <p className="text-xs text-amber-200">
        Vai desfazer o vínculo com <b>{onde}</b>: o contato que contou sai, o telefone que entrou no cadastro errado sai, e a conversa volta pra você vincular no lugar certo.
        Fica registrado que <b>você</b> corrigiu, quando e o motivo.
      </p>
      <Input label="Por que está corrigindo?" placeholder="Ex.: era o Mercado do João, não o Mercado São João" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <div className="flex gap-2 items-center">
        <Button size="sm" variant="danger" loading={desfazer.isPending} disabled={motivo.trim().length < 5} onClick={() => desfazer.mutate({ sessaoId, motivo: motivo.trim() })}>
          Desfazer vínculo
        </Button>
        <button type="button" className="text-xs text-dark-500 underline" onClick={() => setAberto(false)}>
          cancelar
        </button>
      </div>
    </div>
  )
}

function VincularCliente({ sessaoId, telefoneCliente, nomeContato }: { sessaoId: string; telefoneCliente: string | null; nomeContato: string | null }) {
  const utils = trpc.useUtils()
  const [termo, setTermo] = useState('')
  const [busca, setBusca] = useState('')
  const { data, isFetching } = trpc.beemotik.buscarClientes.useQuery({ sessaoId, termo: busca }, { enabled: busca.trim().length >= 2 })
  const vincular = trpc.beemotik.vincularCliente.useMutation({
    onSuccess: (r) => {
      const tel = r.telefoneGravado ? 'Telefone gravado no cadastro do cliente.' : 'O cliente já tinha esse telefone.'
      if (r.registrada) toast.success(`${tel} Conversa registrada${r.conversas > 1 ? ` (${r.conversas} conversas desse número)` : ''}.`)
      else toast(`${tel} Ainda não registrou: ${r.motivo ?? 'motivo desconhecido'}`, { icon: '⚠️' })
      utils.beemotik.conversas.invalidate()
      utils.beemotik.minhasConversas.invalidate()
      utils.beemotik.meuResumo.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!telefoneCliente) return null
  return (
    <div className="mt-3 border-t border-dark-700 pt-3 space-y-2" onClick={(e) => e.stopPropagation()}>
      <p className="text-xs text-dark-400">
        Esse telefone ({telefone(telefoneCliente)}) é de algum cliente? Busque e clique em <b>Vincular</b>. Se não for cliente ainda, use <b>Criar como lead</b> ou <b>Criar prospecção</b>; se for fornecedor, transportadora ou alguém do grupo, marque lá embaixo: o telefone entra no cadastro dele e a conversa conta. As próximas conversas desse
        número já entram sozinhas.
      </p>
      <form
        className="flex items-end gap-2 max-w-xl"
        onSubmit={(e) => {
          e.preventDefault()
          setBusca(termo)
        }}
      >
        <Input placeholder="Nome, código, CNPJ ou telefone" value={termo} onChange={(e) => setTermo(e.target.value)} />
        <Button size="sm" type="submit" variant="secondary" loading={isFetching}>
          Buscar cliente ou prospecção
        </Button>
      </form>
      {data && !data.clientes.length && (
        <p className="text-xs text-dark-500">
          Nenhum cliente encontrado{data.soCarteira ? ' na sua carteira' : data.soDoVendedor ? ' nas empresas desse vendedor' : ''}.
          {data.soCarteira ? ' Se o cliente é de outro vendedor ou ainda não tem cadastro, fale com o gestor.' : ''}
        </p>
      )}
      {data && data.clientes.length > 0 && (
        <div className="space-y-1 max-w-3xl">
          {data.clientes.map((cl) => (
            <div key={cl.id} className="flex items-center justify-between gap-3 rounded-lg bg-dark-800 border border-dark-700 px-3 py-1.5">
              <div className="min-w-0">
                <p className="text-sm text-dark-100 truncate">
                  {cl.razaoSocial} {cl.codigo && <span className="text-xs text-dark-500">· {cl.codigo}</span>}
                  {cl.emProspeccao && <span className="ml-1.5 rounded bg-violet-900/40 px-1.5 py-0.5 text-[10px] text-violet-300">Prospecção</span>}
                </p>
                <p className="text-xs text-dark-500 truncate">
                  {[cl.empresa, cl.vendedor ? `vendedor ${cl.vendedor}` : 'sem vendedor', [cl.cidade, cl.estado].filter(Boolean).join('/'), cl.telefone ? `tel. ${cl.telefone}` : null].filter(Boolean).join(' · ')}
                </p>
              </div>
              <Button size="sm" loading={vincular.isPending && vincular.variables?.clienteId === cl.id} onClick={() => vincular.mutate({ sessaoId, clienteId: cl.id })}>
                Vincular
              </Button>
            </div>
          ))}
        </div>
      )}
      <VincularLead sessaoId={sessaoId} />
      <CriarLead sessaoId={sessaoId} nomeSugerido={nomeContato} />
      <CriarProspeccao sessaoId={sessaoId} nomeSugerido={nomeContato} />
      <NaoECliente sessaoId={sessaoId} nomeSugerido={nomeContato} />
    </div>
  )
}

// Vincular a um lead que já existe (João, 2026-12-14): o lead pode ter mais
// de um telefone — este entra como telefone a mais e a conversa conta.
function VincularLead({ sessaoId }: { sessaoId: string }) {
  const utils = trpc.useUtils()
  const [aberto, setAberto] = useState(false)
  const [termo, setTermo] = useState('')
  const [busca, setBusca] = useState('')
  const { data, isFetching } = trpc.beemotik.buscarLeads.useQuery({ sessaoId, termo: busca }, { enabled: busca.trim().length >= 2 })
  const vincular = trpc.beemotik.vincularLead.useMutation({
    onSuccess: (r) => {
      const tel = r.telefoneGravado ? 'Telefone gravado no lead.' : 'O lead já tinha esse telefone.'
      if (r.registrada) toast.success(`${tel} Conversa registrada no lead${r.conversas > 1 ? ` (${r.conversas} conversas desse número)` : ''}.`)
      else toast(`${tel} Ainda não registrou: ${r.motivo ?? 'motivo desconhecido'}`, { icon: '⚠️' })
      utils.beemotik.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  if (!aberto)
    return (
      <p className="text-xs text-dark-400">
        É de um lead que já existe (com outro número)?{' '}
        <button className="text-gold-400 hover:underline" onClick={() => setAberto(true)}>Vincular a lead</button>
      </p>
    )
  return (
    <div className="space-y-2 rounded-lg border border-dark-700 p-2.5 max-w-3xl">
      <form className="flex items-end gap-2 max-w-xl" onSubmit={(e) => { e.preventDefault(); setBusca(termo) }}>
        <Input autoFocus placeholder="Nome, empresa, e-mail ou telefone do lead" value={termo} onChange={(e) => setTermo(e.target.value)} />
        <Button size="sm" type="submit" variant="secondary" loading={isFetching}>Buscar lead</Button>
      </form>
      {data && !data.leads.length && <p className="text-xs text-dark-500">Nenhum lead encontrado{data.soMeus ? ' entre os seus. Se o lead é de outro vendedor, use Transferir conversa' : ''}.</p>}
      {data?.leads.map((l) => (
        <div key={l.id} className="flex items-center justify-between gap-3 rounded-lg bg-dark-800 border border-dark-700 px-3 py-1.5">
          <div className="min-w-0">
            <p className="text-sm text-dark-100 truncate">{l.name}{l.company ? <span className="text-xs text-dark-500"> · {l.company}</span> : null}</p>
            <p className="text-xs text-dark-500 truncate">{[l.empresa, l.vendedor ? `vendedor ${l.vendedor}` : 'sem vendedor', l.telefone ? `tel. ${l.telefone}` : null, l.status].filter(Boolean).join(' · ')}</p>
          </div>
          <Button size="sm" loading={vincular.isPending && vincular.variables?.leadId === l.id} onClick={() => vincular.mutate({ sessaoId, leadId: l.id })}>Vincular</Button>
        </div>
      ))}
    </div>
  )
}

// Transferir conversa (João, 2026-12-14): chegou no WhatsApp de um, mas o
// cliente/lead é de outro — passa pra ele (sem o grupo do WhatsApp). Sai da
// lista de quem tem o número e conta pra quem recebeu.
function TransferirConversa({ sessaoId }: { sessaoId: string }) {
  const utils = trpc.useUtils()
  const [aberto, setAberto] = useState(false)
  const [para, setPara] = useState('')
  const [obs, setObs] = useState('')
  const { data } = trpc.beemotik.opcoesTransferir.useQuery({ sessaoId }, { enabled: aberto })
  const escolhido = para || (data?.sugestao ? String(data.sugestao) : '')
  const transferir = trpc.beemotik.transferirConversa.useMutation({
    onSuccess: (r) => {
      toast.success(`Conversa transferida para ${r.para}${r.registrada ? ' e registrada pra ele(a)' : ` — ${r.motivo ?? 'aparece no Meu WhatsApp dele(a)'}`}.`)
      setAberto(false)
      utils.beemotik.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="mt-3 border-t border-dark-700 pt-3" onClick={(e) => e.stopPropagation()}>
      {!aberto ? (
        <button className="text-xs text-sky-300 hover:underline" onClick={() => setAberto(true)}>↪ Transferir conversa para outro vendedor</button>
      ) : (
        <div className="space-y-2 max-w-xl">
          <p className="text-xs text-dark-400">A conversa sai daqui e vai pro Meu WhatsApp de quem você escolher; o contato passa a contar pra ele(a). Se já tinha contado pra você, sai da sua conta.</p>
          <Select
            value={escolhido}
            onChange={(e) => setPara(e.target.value)}
            placeholder={data ? 'Escolha quem recebe' : 'Carregando...'}
            options={(data?.pessoas ?? []).map((p) => ({ value: String(p.id), label: `${p.nome}${p.id === data?.sugestao ? ' — dono desse telefone' : p.temWhatsapp ? ' · tem WhatsApp ligado' : ''} (${p.empresa})` }))}
          />
          <Input placeholder="Observação (opcional)" value={obs} onChange={(e) => setObs(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button size="sm" disabled={!escolhido} loading={transferir.isPending} onClick={() => transferir.mutate({ sessaoId, paraId: Number(escolhido), observacao: obs || undefined })}>Transferir</Button>
          </div>
        </div>
      )}
    </div>
  )
}

function hojeBr() {
  return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10)
}

function Conversas({ modo = 'admin' }: { modo?: 'admin' | 'meu' }) {
  const meu = modo === 'meu'
  const utils = trpc.useUtils()
  const [filtro, setFiltro] = useState<'todas' | 'registradas' | 'fora' | 'outros'>(meu ? 'fora' : 'todas')
  const [empresaId, setEmpresaId] = useState('')
  const [userId, setUserId] = useState('')
  const [de, setDe] = useState(() => hojeBr().slice(0, 8) + '01')
  const [ate, setAte] = useState(hojeBr)
  const [busca, setBusca] = useState('')
  const [buscaFeita, setBuscaFeita] = useState('')
  const [aberta, setAberta] = useState<string | null>(null)
  const entrada = { filtro, empresaId: empresaId ? Number(empresaId) : null, userId: userId ? Number(userId) : null, de: de || undefined, ate: ate || undefined, busca: buscaFeita || undefined }
  const qAdmin = trpc.beemotik.conversas.useQuery(entrada, { placeholderData: (anterior) => anterior, enabled: !meu })
  const qMeu = trpc.beemotik.minhasConversas.useQuery(entrada, { placeholderData: (anterior) => anterior, enabled: meu })
  const { data, isLoading, isFetching } = meu ? qMeu : qAdmin
  const tentar = trpc.beemotik.tentarDeNovo.useMutation({
    onSuccess: (r) => {
      toast.success(`${r.tentadas} tentada(s) · ${r.aindaFora} ainda de fora`)
      utils.beemotik.conversas.invalidate()
    },
    onError: (e) => toast.error(e.message),
  })
  const lista = data?.lista ?? []
  const limpar = () => {
    setEmpresaId('')
    setUserId('')
    setDe(hojeBr().slice(0, 8) + '01')
    setAte(hojeBr())
    setBusca('')
    setBuscaFeita('')
    setFiltro(meu ? 'fora' : 'todas')
  }

  return (
    <div className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-dark-100">{meu ? 'Minhas conversas' : 'Conversas que chegaram'}</h2>
        {!meu && <Button size="sm" variant="secondary" loading={tentar.isPending} onClick={() => tentar.mutate({})}>
          <RefreshCw size={14} className="mr-1" /> Tentar de novo as de fora
        </Button>}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
        {!meu && <><Select
          label="Empresa"
          options={[{ value: '', label: 'Todas' }, ...(data?.opcoesEmpresas ?? []).map((e) => ({ value: String(e.id), label: e.nome }))]}
          value={empresaId}
          onChange={(e) => {
            setEmpresaId(e.target.value)
            setUserId('')
          }}
        />
        <Select
          label="Vendedor"
          options={[{ value: '', label: 'Todos' }, ...(data?.opcoesVendedores ?? []).map((v) => ({ value: String(v.id), label: v.nome }))]}
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
        /></>}
        <Input label="De" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
        <Input label="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
        <form
          className="col-span-2 flex gap-2 items-end"
          onSubmit={(e) => {
            e.preventDefault()
            setBuscaFeita(busca)
          }}
        >
          <Input label="Buscar" placeholder="cliente, telefone ou palavra do resumo" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <Button size="sm" type="submit" variant="secondary">
            Buscar
          </Button>
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(['todas', 'registradas', 'fora', 'outros'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFiltro(f)}
            className={`text-xs px-3 py-1 rounded-full border ${filtro === f ? 'border-gold-500 text-gold-300' : 'border-dark-600 text-dark-400'}`}
          >
            {f === 'todas' ? 'Todas' : f === 'registradas' ? 'Registradas' : f === 'fora' ? 'Ficaram de fora' : 'Fornecedor / transportadora / interno'}
            {data && <span className="ml-1 font-semibold">{data.totais[f]}</span>}
          </button>
        ))}
        <button onClick={limpar} className="text-xs text-dark-400 hover:text-dark-200 underline ml-1">
          Limpar filtros
        </button>
        {isFetching && <span className="text-xs text-dark-500">atualizando…</span>}
      </div>

      {isLoading && <div className="h-24 rounded-xl bg-dark-900 animate-pulse" />}
      {data && !lista.length && <p className="text-sm text-dark-400">Nenhuma conversa com esses filtros.</p>}
      {lista.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-dark-400 text-left">
                <th className="py-1.5 pr-3 font-medium">Início</th>
                <th className="py-1.5 pr-3 font-medium">Vendedor</th>
                <th className="py-1.5 pr-3 font-medium">Cliente</th>
                <th className="py-1.5 pr-3 font-medium">Mensagens</th>
                <th className="py-1.5 font-medium">Situação</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <Fragment key={c.sessaoId}>
                  <tr className="border-t border-dark-700/70 cursor-pointer hover:bg-dark-700/30" onClick={() => setAberta(aberta === c.sessaoId ? null : c.sessaoId)}>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{dataHoraBr(c.iniciadaEm)}</td>
                    <td className="py-1.5 pr-3">
                      {c.vendedor ?? <span className="text-dark-500">{telefone(c.canalNumero)}</span>}
                      {c.empresa && <span className="block text-xs text-dark-500">{c.empresa}</span>}
                      {c.transferencia && <span className="block text-xs text-sky-300">↪ veio do WhatsApp de {c.transferencia.de ?? '—'}{c.transferencia.por ? '' : ' (lead é dele)'}</span>}
                    </td>
                    <td className="py-1.5 pr-3">
                      {c.cliente ?? c.contatoNome ?? '—'}
                      <span className="block text-xs text-dark-500">{telefone(c.contatoTelefone)}</span>
                    </td>
                    <td className="py-1.5 pr-3 text-dark-300">
                      {c.mensagens ?? '—'}
                      {c.primeiraDirecao === 'inbound' && <span className="block text-xs text-dark-500">cliente começou</span>}
                    </td>
                    <td className="py-1.5">
                      {c.onde ? (
                        <span className={ONDE[c.onde].classe}>✓ {ONDE[c.onde].label}</span>
                      ) : (
                        <span className={`text-xs ${TIPO_AGENDA[c.motivo ?? ''] ? TIPO_AGENDA[c.motivo!].classe : 'text-amber-300'}`}>{c.motivoTexto ?? 'aguardando'}</span>
                      )}
                      {!c.encerradaEm && <span className="block text-xs text-dark-500">conversa em andamento</span>}
                      {c.correcoes.length > 0 && <span className="block text-xs text-amber-300">✏️ vínculo corrigido</span>}
                    </td>
                  </tr>
                  {aberta === c.sessaoId && (
                    <tr className="bg-dark-900/60">
                      <td colSpan={5} className="p-3 text-sm text-dark-200 whitespace-pre-wrap">
                        {c.resumo ? `Resumo da Beemotik: ${c.resumo}` : 'O resumo chega quando a conversa terminar (8h sem mensagem).'}
                        {!meu && !c.onde && (
                          <div className="mt-2">
                            <Button size="sm" variant="secondary" loading={tentar.isPending} onClick={() => tentar.mutate({ sessaoId: c.sessaoId })}>
                              Tentar registrar esta
                            </Button>
                          </div>
                        )}
                        {c.correcoes.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {c.correcoes.map((k, i) => (
                              <p key={i} className="text-xs text-amber-300">
                                {k.motivo?.startsWith('Transferida para')
                                  ? `↪ ${k.motivo} por ${k.por ?? '—'} em ${dataHoraBr(k.em)} (era: ${k.antes})`
                                  : `✏️ Corrigido por ${k.por ?? '—'} em ${dataHoraBr(k.em)} — estava em: ${k.antes}${k.motivo ? ` · motivo: ${k.motivo}` : ''}`}
                              </p>
                            ))}
                          </div>
                        )}
                        {(c.clienteId || c.leadId || c.agendaContatoId) && (
                          <CorrigirVinculo sessaoId={c.sessaoId} onde={c.cliente ?? (c.leadId ? 'o lead' : 'o cliente')} />
                        )}
                        {!c.onde && c.motivo === 'cliente_nao_encontrado' && (
                          <VincularCliente sessaoId={c.sessaoId} telefoneCliente={c.contatoTelefone} nomeContato={c.contatoNome} />
                        )}
                        {c.vendedorId && <TransferirConversa sessaoId={c.sessaoId} />}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {data?.cortou && <p className="text-xs text-dark-500 mt-2">Mostrando as 500 mais recentes — use os filtros pra achar as outras.</p>}
        </div>
      )}
    </div>
  )
}

export default function Beemotik() {
  return (
    <div className="space-y-5 max-w-6xl">
      <div>
        <h1 className="text-xl font-bold text-dark-50 flex items-center gap-2">
          <Smartphone size={20} /> WhatsApp (Beemotik)
        </h1>
        <p className="text-sm text-dark-400">
          A Beemotik lê as conversas de WhatsApp dos vendedores e avisa o CRM. Cada conversa vira contato confirmado no card do cliente, igual clicar no WhatsApp e em Confirmar. Se o
          vendedor já tinha clicado no WhatsApp e não confirmou, o CRM confirma aquele — não conta duas vezes.
        </p>
      </div>
      <Configuracao />
      <Numeros />
      <Conversas />
    </div>
  )
}

// Tela do vendedor (João, 2026-12-14): cada um vê as próprias conversas e
// vincula o telefone desconhecido a um cliente da carteira dele.
export function MeuWhatsapp() {
  const { data } = trpc.beemotik.meuResumo.useQuery()
  return (
    <div className="space-y-5 max-w-6xl">
      <div>
        <h1 className="text-xl font-bold text-dark-50 flex items-center gap-2">
          <Smartphone size={20} /> Meu WhatsApp
        </h1>
        <p className="text-sm text-dark-400">
          Suas conversas de WhatsApp que a Beemotik leu. Cada uma conta como contato no card do cliente, sozinha. Quando o telefone não está em nenhum cliente seu, ela fica em
          <b> Ficaram de fora</b>: clique na conversa, busque o cliente e clique em <b>Vincular</b> — o telefone entra no cadastro e as próximas conversas já contam sozinhas. Também dá pra <b>Vincular a lead</b> ou a uma <b>prospecção</b> que já existe (o número entra como telefone a mais). Se ainda não é cliente, clique em <b>Criar como lead</b>. Chegou no seu WhatsApp mas o cliente é de outro vendedor? Abra a conversa e clique em <b>Transferir conversa</b>.
        </p>
      </div>
      {data && !data.temNumero ? (
        <p className="text-sm text-amber-300">Seu número de WhatsApp ainda não foi ligado ao seu usuário. Fale com o gestor.</p>
      ) : (
        <Conversas modo="meu" />
      )}
    </div>
  )
}

import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { trpc } from '../lib/trpc'
import { useAuth } from '../contexts/AuthContext'
import { Input } from '../components/ui/Input'
import Select from '../components/ui/Select'
import Button from '../components/ui/Button'
import CampoOrigemMarketing, { type OrigemMarketingTipo } from '../components/CampoOrigemMarketing'

const REGIOES = [
  { value: 'norte', label: 'Norte' },
  { value: 'nordeste', label: 'Nordeste' },
  { value: 'centro_oeste', label: 'Centro-Oeste' },
  { value: 'sudeste', label: 'Sudeste' },
  { value: 'sul', label: 'Sul' },
]

export default function ClienteNovo() {
  const { user, empresaAtivaId } = useAuth()
  const navigate = useNavigate()
  const basePath = user?.role === 'admin' ? '/admin' : '/vendedor'
  const utils = trpc.useUtils()

  const [tipoPessoa, setTipoPessoa] = useState<'juridica' | 'fisica'>('juridica')
  const [razaoSocial, setRazaoSocial] = useState('')
  const [cnpj, setCnpj] = useState('')
  const [cpf, setCpf] = useState('')
  const [codigo, setCodigo] = useState('')
  const [inscricaoEstadual, setInscricaoEstadual] = useState('')
  const [regiao, setRegiao] = useState('')
  const [estado, setEstado] = useState('')
  const [cidade, setCidade] = useState('')
  // Endereço estruturado — cadastro precisa sair completo daqui pra depois
  // alimentar sozinho a geração de Pedido (Odin Compressores), sem
  // redigitar nada. Pedido do João, 2026-09-15.
  const [endereco, setEndereco] = useState('')
  const [numero, setNumero] = useState('')
  const [complemento, setComplemento] = useState('')
  const [bairro, setBairro] = useState('')
  const [cep, setCep] = useState('')
  const [telefoneWhatsapp, setTelefoneWhatsapp] = useState('')
  const [telefonesExtras, setTelefonesExtras] = useState<{ numero: string; rotulo: string }[]>([])
  const [email, setEmail] = useState('')
  const [vendedorAtualId, setVendedorAtualId] = useState('')
  const [revendaId, setRevendaId] = useState('')
  const [classificacaoComercial, setClassificacaoComercial] = useState('')
  const [origemMarketing, setOrigemMarketing] = useState(false)
  const [origemMarketingTipo, setOrigemMarketingTipo] = useState<OrigemMarketingTipo>('padrao')

  const { data: vendors } = trpc.users.vendors.useQuery(undefined, { enabled: user?.role === 'admin' })
  // Revenda Responsável — só Odin Compressores, igual o cadastro do
  // sistema legado. Pedido do João, 2026-10-06.
  const { data: empresas } = trpc.empresas.list.useQuery()
  const empresaAtiva = empresas?.find((e) => e.id === empresaAtivaId)
  const ehOdinCompressores = empresaAtiva?.slug === 'odin-compressores'
  const { data: revendas } = trpc.revendas.listar.useQuery(undefined, { enabled: ehOdinCompressores, retry: false })
  const vaiProSap = useVaiProCadastroSap()

  const [buscandoCnpj, setBuscandoCnpj] = useState(false)

  async function buscarCnpj() {
    const digitos = cnpj.replace(/\D/g, '')
    if (digitos.length !== 14) return toast.error('Digite os 14 dígitos do CNPJ antes de buscar.')
    setBuscandoCnpj(true)
    try {
      const dados = await utils.clientes.cnpjLookup.fetch({ cnpj: digitos })
      if (!dados) return toast.error('Não foi possível consultar este CNPJ agora. Preencha manualmente.')
      setRazaoSocial(dados.razaoSocial)
      setEstado(dados.estado)
      setCidade(dados.cidade)
      if (dados.regiao) setRegiao(dados.regiao)
      if (dados.endereco) setEndereco(dados.endereco)
      if (dados.numero) setNumero(dados.numero)
      if (dados.complemento) setComplemento(dados.complemento)
      if (dados.bairro) setBairro(dados.bairro)
      if (dados.cep) setCep(dados.cep)
      if (dados.email && !email) setEmail(dados.email)
      if (dados.inscricaoEstadual && !inscricaoEstadual.trim()) setInscricaoEstadual(dados.inscricaoEstadual)
      toast.success(
        dados.inscricaoEstadual
          ? 'Dados preenchidos a partir da Receita Federal, com a inscrição estadual.'
          : dados.inscricoesEstaduais.length
            ? 'Dados preenchidos. A inscrição estadual encontrada está baixada/inativa — confira com o cliente.'
            : 'Dados preenchidos a partir da Receita Federal. Inscrição estadual não encontrada — preencha se tiver.'
      )
    } catch (err: any) {
      toast.error(err.message ?? 'Falha na consulta.')
    } finally {
      setBuscandoCnpj(false)
    }
  }

  const adicionarTelefoneMut = trpc.telefones.adicionar.useMutation()

  const createMut = trpc.clientes.create.useMutation({
    async onSuccess(data) {
      if (data.restaurado) toast.success('Esse CNPJ/CPF tinha um cadastro excluído — ele voltou para a carteira com os dados novos.', { duration: 8000 })
      const validos = telefonesExtras.filter((t) => t.numero.trim())
      if (validos.length) {
        await Promise.all(
          validos.map((t) => adicionarTelefoneMut.mutateAsync({ clienteId: data.id, numero: t.numero.trim(), rotulo: t.rotulo.trim() || undefined }))
        )
      }
      toast.success('Cliente cadastrado')
      navigate(`${basePath}/clientes/${data.id}`)
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!regiao) return toast.error('Selecione a região.')
    if (ehOdinCompressores && !revendaId) return toast.error('Selecione a revenda responsável.')
    createMut.mutate({
      razaoSocial,
      cnpj: tipoPessoa === 'juridica' ? cnpj : undefined,
      cpf: tipoPessoa === 'fisica' ? cpf : undefined,
      codigo: codigo || undefined,
      inscricaoEstadual: inscricaoEstadual || undefined,
      regiao: regiao as any,
      estado: estado || undefined,
      cidade: cidade || undefined,
      endereco: endereco || undefined,
      numero: numero || undefined,
      complemento: complemento || undefined,
      bairro: bairro || undefined,
      cep: cep || undefined,
      telefoneWhatsapp: telefoneWhatsapp || undefined,
      email: email || undefined,
      vendedorAtualId: vendedorAtualId ? Number(vendedorAtualId) : undefined,
      revendaId: revendaId ? Number(revendaId) : undefined,
      classificacaoComercial: ehOdinCompressores && classificacaoComercial ? (classificacaoComercial as 'revenda' | 'consumidor_final') : undefined,
      origemMarketing,
      origemMarketingTipo: origemMarketing ? origemMarketingTipo : undefined,
    })
  }

  if (vaiProSap === null) return null
  if (vaiProSap) return <Navigate to={`${basePath}/cadastro-clientes?novo=1`} replace />

  return (
    <div className="p-6 max-w-xl space-y-4">
      <h1 className="font-heading text-xl text-dark-50">Novo cliente</h1>
      <form onSubmit={handleSubmit} className="space-y-4 bg-dark-800 border border-dark-600 rounded-2xl p-5">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTipoPessoa('juridica')}
            className={`flex-1 text-sm rounded-xl px-3 py-2 border ${
              tipoPessoa === 'juridica' ? 'bg-gold-500/10 border-gold-500 text-gold-300' : 'border-dark-600 text-dark-300'
            }`}
          >
            Pessoa Jurídica
          </button>
          <button
            type="button"
            onClick={() => setTipoPessoa('fisica')}
            className={`flex-1 text-sm rounded-xl px-3 py-2 border ${
              tipoPessoa === 'fisica' ? 'bg-gold-500/10 border-gold-500 text-gold-300' : 'border-dark-600 text-dark-300'
            }`}
          >
            Pessoa Física
          </button>
        </div>
        {tipoPessoa === 'juridica' ? (
          <div className="flex gap-2 items-end">
            <Input label="CNPJ (opcional)" value={cnpj} onChange={(e) => setCnpj(e.target.value)} className="flex-1" />
            <Button type="button" variant="secondary" onClick={buscarCnpj} loading={buscandoCnpj}>
              Buscar CNPJ
            </Button>
          </div>
        ) : (
          <Input label="CPF (opcional)" value={cpf} onChange={(e) => setCpf(e.target.value)} placeholder="000.000.000-00" />
        )}
        <Input label="Razão social" value={razaoSocial} onChange={(e) => setRazaoSocial(e.target.value)} required />
        {tipoPessoa === 'juridica' && (
          <div className="grid grid-cols-2 gap-3">
            <Input label="Código (opcional)" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
            <Input label="Inscrição Estadual (opcional)" value={inscricaoEstadual} onChange={(e) => setInscricaoEstadual(e.target.value)} />
          </div>
        )}
        {tipoPessoa === 'fisica' && (
          <Input label="Código (opcional)" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
        )}
        <div className="grid grid-cols-3 gap-3">
          <Select label="Região" value={regiao} onChange={(e) => setRegiao(e.target.value)} placeholder="Selecione..." options={REGIOES} />
          <Input label="Estado" value={estado} onChange={(e) => setEstado(e.target.value)} />
          <Input label="Cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} />
        </div>
        <div className="grid grid-cols-[1fr_100px] gap-3">
          <Input label="Endereço (opcional)" value={endereco} onChange={(e) => setEndereco(e.target.value)} />
          <Input label="Número" value={numero} onChange={(e) => setNumero(e.target.value)} />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Input label="Complemento (opcional)" value={complemento} onChange={(e) => setComplemento(e.target.value)} />
          <Input label="Bairro (opcional)" value={bairro} onChange={(e) => setBairro(e.target.value)} />
          <Input label="CEP (opcional)" value={cep} onChange={(e) => setCep(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input label="WhatsApp" value={telefoneWhatsapp} onChange={(e) => setTelefoneWhatsapp(e.target.value)} />
          <Input label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-2">
          <label className="text-sm text-dark-200 font-medium">Outros telefones (opcional)</label>
          {telefonesExtras.map((t, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center">
              <Input
                placeholder="Número"
                value={t.numero}
                onChange={(e) => setTelefonesExtras(telefonesExtras.map((item, idx) => (idx === i ? { ...item, numero: e.target.value } : item)))}
              />
              <Input
                placeholder="Rótulo (opcional)"
                value={t.rotulo}
                onChange={(e) => setTelefonesExtras(telefonesExtras.map((item, idx) => (idx === i ? { ...item, rotulo: e.target.value } : item)))}
              />
              <button
                type="button"
                onClick={() => setTelefonesExtras(telefonesExtras.filter((_, idx) => idx !== i))}
                className="text-red-400 hover:text-red-300 text-xs"
              >
                Remover
              </button>
            </div>
          ))}
          <Button type="button" size="sm" variant="secondary" onClick={() => setTelefonesExtras([...telefonesExtras, { numero: '', rotulo: '' }])}>
            + Adicionar telefone
          </Button>
        </div>
        {ehOdinCompressores && (
          <Select
            label="Revenda Responsável *"
            value={revendaId}
            onChange={(e) => setRevendaId(e.target.value)}
            placeholder="Selecione..."
            options={(revendas ?? []).map((r) => ({ value: r.id, label: r.nome }))}
          />
        )}
        {ehOdinCompressores && (
          <Select
            label="Consumidor Final ou Revenda"
            value={classificacaoComercial}
            onChange={(e) => setClassificacaoComercial(e.target.value)}
            placeholder="Selecione..."
            options={[
              { value: 'revenda', label: 'Revenda' },
              { value: 'consumidor_final', label: 'Consumidor Final' },
            ]}
          />
        )}
        {user?.role === 'admin' && (
          <Select
            label="Vendedor responsável (opcional)"
            value={vendedorAtualId}
            onChange={(e) => setVendedorAtualId(e.target.value)}
            placeholder="Sem vendedor"
            options={(vendors ?? []).map((v) => ({ value: v.id, label: v.name }))}
          />
        )}
        <CampoOrigemMarketing
          checked={origemMarketing}
          onCheckedChange={setOrigemMarketing}
          tipo={origemMarketingTipo}
          onTipoChange={setOrigemMarketingTipo}
        />
        <Button type="submit" loading={createMut.isPending} className="w-full">
          Cadastrar
        </Button>
      </form>
    </div>
  )
}

// Quem tem a tela Cadastro de clientes (SAP) não cria mais cliente pelo
// cadastro manual (código M…): vai direto pro cadastro do SAP. Caso 07/12/26:
// Josemeri criou pelo "Novo cliente" (entrou na carteira na hora) e depois
// abriu outro cadastro no SAP, que ficou em rascunho. Super admin continua
// com o manual. null = ainda carregando. (João, 2026-12-07)
const EMPRESAS_CADASTRO_SAP = ['joitec', 'odin-tubos', 'joitec-automacao', 'odin-compressores']
export function useVaiProCadastroSap(): boolean | null {
  const { user, empresaAtivaId } = useAuth()
  const { data: minhas } = trpc.permissoes.minhasPermissoes.useQuery(undefined, { enabled: !!user && !user.superAdmin })
  const { data: empresas } = trpc.empresas.list.useQuery()
  if (!user) return null
  if (user.superAdmin) return false
  if (!minhas || !empresas) return null
  const slug = empresas.find((e) => e.id === empresaAtivaId)?.slug ?? ''
  return minhas.includes('cadastro_cliente_sap') && EMPRESAS_CADASTRO_SAP.includes(slug)
}

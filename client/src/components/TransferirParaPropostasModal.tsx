import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { trpc } from '../lib/trpc'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Input, Textarea } from './ui/Input'
import ProductSelector from './ProductSelector'
import CampoCnpjProposta from './propostas/CampoCnpjProposta'
import { documentoValido, formatarDocumento, normalizarDocumento } from '../lib/documentoCliente'

// Lead "Ganho" da Odin Compressores vira Proposta (não Carteira — essa
// empresa não usa) — diferente da "Nova Proposta" comum (só exige nome),
// aqui o vendedor é obrigado a já dizer o que está sendo proposto antes
// de transferir. Dali pra frente segue o funil normal de Propostas.
export default function TransferirParaPropostasModal({
  open,
  onClose,
  leadId,
  telefoneSugerido,
  codSapSugerido,
  cnpjSugerido,
}: {
  open: boolean
  onClose: () => void
  leadId: number
  telefoneSugerido: string
  codSapSugerido?: string | null
  cnpjSugerido?: string | null
}) {
  const utils = trpc.useUtils()
  const [produtosDescricao, setProdutosDescricao] = useState('')
  const [produtosItens, setProdutosItens] = useState('')
  const [clienteWhatsapp, setClienteWhatsapp] = useState('')
  const [formaPagamento, setFormaPagamento] = useState('')
  const [codSap, setCodSap] = useState('')
  const [cnpj, setCnpj] = useState('')
  const [observacoes, setObservacoes] = useState('')

  useEffect(() => {
    if (open) {
      setClienteWhatsapp(telefoneSugerido)
      // Se o lead já tem código SAP (cadastrado antes, em LeadDetail), vem
      // pré-preenchido — o vendedor só digita aqui quando ainda não tem.
      setCodSap(codSapSugerido ?? '')
      // CNPJ que veio com o lead (formulário da Meta / Receita).
      setCnpj(formatarDocumento(cnpjSugerido))
    }
  }, [open, telefoneSugerido, codSapSugerido, cnpjSugerido])

  const mut = trpc.leads.transferirParaPropostas.useMutation({
    onSuccess() {
      toast.success('Proposta criada')
      utils.leads.get.invalidate({ id: leadId })
      onClose()
    },
    onError(err) {
      toast.error(err.message)
    },
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!produtosDescricao.trim()) return toast.error('Descreva o que está sendo proposto')
    if (!documentoValido(cnpj)) return toast.error('Informe o CNPJ (ou CPF, ou RUC do exterior) do cliente')
    mut.mutate({
      leadId,
      produtosDescricao,
      produtosItens: produtosItens || undefined,
      clienteWhatsapp: clienteWhatsapp || undefined,
      formaPagamento: formaPagamento || undefined,
      codSap: codSap.trim() || undefined,
      cnpj: normalizarDocumento(cnpj),
      observacoes: observacoes || undefined,
    })
  }

  return (
    <Modal open={open} onClose={onClose} title="Transferir pra Propostas">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-dark-500">Diz o que está sendo proposto antes de virar um card em Propostas — o resto (PDF, negociação) segue o fluxo normal de lá.</p>
        <div>
          <label className="text-xs text-dark-400 mb-1 block">Produtos/Serviços *</label>
          <ProductSelector
            value={produtosDescricao}
            onChange={setProdutosDescricao}
            itensJson={produtosItens}
            onItensChange={setProdutosItens}
          />
        </div>
        <CampoCnpjProposta valor={cnpj} onChange={setCnpj} />
        <Input label="WhatsApp do cliente" value={clienteWhatsapp} onChange={(e) => setClienteWhatsapp(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Forma de pagamento (opcional)" value={formaPagamento} onChange={(e) => setFormaPagamento(e.target.value)} />
          <Input label="Código SAP (opcional)" value={codSap} onChange={(e) => setCodSap(e.target.value)} />
        </div>
        <Textarea label="Observações (opcional)" value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} />
        <div className="flex gap-3 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" loading={mut.isPending}>
            Criar proposta
          </Button>
        </div>
      </form>
    </Modal>
  )
}

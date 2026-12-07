import Modal from '../ui/Modal'

// Explicação simples das 4 prioridades (pedido do João, 2026-12-07) — a
// tabela da Jéssica em linguagem do dia a dia, com exemplos.
const ITENS = [
  {
    cor: 'bg-red-600',
    nome: 'Crítica',
    frase: 'Larga o que está fazendo.',
    quando: 'Se não resolver agora, a empresa perde dinheiro, leva multa ou a operação para.',
    exemplos: ['Boleto de fornecedor vence hoje e ainda não foi pago', 'Banco bloqueou a conta', 'Caminhão parado esperando nota'],
    sistema: 'Fica sempre no topo da coluna. É a única que justifica interromper outra pessoa.',
  },
  {
    cor: 'bg-orange-500',
    nome: 'Alta',
    frase: 'Hoje, sem falta.',
    quando: 'Precisa estar resolvida até o fim do dia, mas não precisa largar tudo agora.',
    exemplos: ['Cliente pediu 2ª via do boleto', 'Conferência de faturamento do dia', 'Retorno que você prometeu pra hoje'],
    sistema: 'Aparece logo depois das Críticas e entra em “Urgentes” no Meu dia.',
  },
  {
    cor: 'bg-blue-500',
    nome: 'Normal',
    frase: 'No prazo combinado.',
    quando: 'A maioria das tarefas. Faça na ordem, respeitando a data do prazo.',
    exemplos: ['Organizar documentos da semana', 'Responder fornecedor até sexta', 'Atualizar planilha de remessas'],
    sistema: 'Se não escolher nada, o cartão nasce Normal. Fica vermelho se passar do prazo.',
  },
  {
    cor: 'bg-slate-500',
    nome: 'Programada',
    frase: 'Não é pra agora, mas não pode esquecer.',
    quando: 'Tem uma data lá na frente. Fica guardada e você só acompanha até chegar o dia.',
    exemplos: ['Renovar o seguro em março', 'Reunião de fechamento no dia 5', 'Parcela que vence dia 20 do mês que vem'],
    sistema: 'Fica no fim da coluna pra não atrapalhar o dia. Coloque a data no Prazo (e um lembrete, se quiser). Quando estiver chegando, mude para Normal ou Alta.',
  },
]

export default function ComoUsarPrioridades({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Como funcionam as prioridades" size="lg">
      <div className="space-y-3">
        <p className="text-sm text-dark-300">
          A ideia é <b className="text-dark-100">não tratar tudo como urgente</b>. Antes de criar o cartão, pergunte: <i>“o que acontece se isso ficar pra amanhã?”</i>
        </p>
        {ITENS.map((p) => (
          <div key={p.nome} className="rounded-xl border border-dark-700 bg-dark-900/40 p-3">
            <div className="flex items-center gap-2">
              <span className={`h-3 w-3 rounded-full ${p.cor}`} />
              <span className="font-semibold text-dark-50">{p.nome}</span>
              <span className="text-sm text-gold-300">— {p.frase}</span>
            </div>
            <p className="text-sm text-dark-200 mt-1">{p.quando}</p>
            <p className="text-xs text-dark-400 mt-1">Exemplos: {p.exemplos.join(' · ')}</p>
            <p className="text-xs text-dark-500 mt-1">No CRM: {p.sistema}</p>
          </div>
        ))}
        <div className="rounded-xl border border-gold-700/40 bg-gold-900/10 p-3 text-sm text-gold-100">
          <b>Regra de ouro:</b> antes de interromper alguém, pergunte “isso é Crítica?”. Se não for, crie um cartão pra pessoa (ou coloque ela no cartão) e deixe ela seguir o que estava fazendo.
        </div>
      </div>
    </Modal>
  )
}

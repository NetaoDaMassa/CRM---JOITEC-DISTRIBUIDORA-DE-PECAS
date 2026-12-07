import { BookOpen, ListOrdered, Ship, Calculator, BookA, Bell, Users } from 'lucide-react'
import { INCOTERMS, STATUS, ORDEM_STATUS, COLUNAS_QUADRO } from '@server/lib/importacoesRegras'
import { TERMOS } from '../../lib/importacoesShared'

// Guia das Importações 2.0 — resumo do "Guia de Importação" e do "Manual
// Completo de Importação" (pasta ~/Downloads/importacoes do João), já
// adaptado ao que a tela faz.

function Secao({ titulo, icone: I, children }: { titulo: string; icone: typeof BookOpen; children: React.ReactNode }) {
  return (
    <section className="bg-dark-800 border border-dark-600 rounded-2xl p-5 space-y-3">
      <h2 className="text-base font-semibold text-dark-100 flex items-center gap-2">
        <I size={16} className="text-cyan-300" /> {titulo}
      </h2>
      <div className="text-sm text-dark-300 leading-relaxed space-y-2">{children}</div>
    </section>
  )
}

const GLOSSARIO: [string, string][] = [
  ['Código do processo', TERMOS.codigo],
  ['PO', TERMOS.po],
  ['PI (Proforma Invoice)', TERMOS.pi],
  ['Commercial Invoice', TERMOS.invoice],
  ['Packing List', 'Lista de volumes, pesos e medidas de cada caixa. Usada na conferência física e no desembaraço.'],
  ['BL', TERMOS.bl],
  ['ETD / ETA', `${TERMOS.etd} ${TERMOS.eta}`],
  ['Free time / Demurrage', TERMOS.freeTime],
  ['Trading', TERMOS.trading],
  ['Despachante', TERMOS.despachante],
  ['DI / DUIMP', TERMOS.di],
  ['Canal', TERMOS.canal],
  ['NCM', TERMOS.ncm],
  ['Valor aduaneiro', TERMOS.valorAduaneiro],
  ['Fator de custo', TERMOS.fator],
  ['Custo de entrada', TERMOS.custoEntrada],
  ['Crédito de imposto', TERMOS.creditos],
  ['Sinal / Saldo', `${TERMOS.sinal} ${TERMOS.saldo}`],
  ['Lead time', TERMOS.leadTime],
]

export default function GuiaImportacoes() {
  const etapas = ORDEM_STATUS.filter((s) => STATUS[s].etapa)
  return (
    <div className="space-y-4 max-w-5xl">
      <Secao titulo="Para que serve" icone={BookOpen}>
        <p>
          Cada importação vira um <b>processo</b> com código próprio (ex.: <b>ODIN 017.26</b>). Do momento em que Compras começa a montar o pedido até a mercadoria entrar no estoque, tudo fica aqui:
          aprovação do dono, PI, pagamentos e câmbio, produção, embarque, chegada, desembaraço, custos e documentos.
        </p>
        <p>
          A regra de ouro: <b>ninguém paga, embarca ou recebe nada sem o código do processo</b>. O status sempre anda para frente, e o CRM avisa quando algo fica parado.
        </p>
      </Secao>

      <Secao titulo="Quem faz o quê" icone={Users}>
        <ul className="list-disc pl-5 space-y-1">
          <li><b>Compras</b> — registra o processo, monta o pedido, fala com o agente na China e a trading, atualiza datas, lança itens, pagamentos, custos e documentos.</li>
          <li><b>Dono (permissão "aprovar")</b> — aprova ou pede ajuste no pedido antes de ir ao fornecedor. Recebe o aviso no sininho.</li>
          <li><b>Financeiro</b> — paga sinal, saldo e impostos só com o código do processo; Compras marca como pago com o câmbio do dia.</li>
          <li><b>Trading (IZE) e despachante</b> — registro da DI/DUIMP, câmbio, impostos e liberação. Os números do extrato vão para a aba Custos.</li>
        </ul>
      </Secao>

      <Secao titulo="As 13 etapas" icone={ListOrdered}>
        <ol className="space-y-2">
          {etapas.map((s) => {
            const st = STATUS[s]
            return (
              <li key={s} className="rounded-xl border border-dark-700 p-3">
                <p className="text-dark-100 font-semibold">
                  {st.etapa}. {st.rotulo} <span className="font-normal text-xs text-dark-500">· {st.quem}{st.prazo ? ` · prazo: ${st.prazo}` : ''}</span>
                </p>
                <p className="text-dark-300">{st.oQueFazer}</p>
                <p className="text-xs text-dark-500">Preencher: {st.preencher}</p>
              </li>
            )
          })}
        </ol>
      </Secao>

      <Secao titulo="Legenda do quadro" icone={Ship}>
        <div className="grid sm:grid-cols-2 gap-2">
          {COLUNAS_QUADRO.map((c) => (
            <div key={c.id} className="rounded-xl border border-dark-700 p-2.5">
              <p className="text-dark-100 font-medium">{c.rotulo}</p>
              <p className="text-xs text-dark-400">{c.dica}</p>
              <div className="flex flex-wrap gap-1 mt-1.5">
                {ORDEM_STATUS.filter((s) => STATUS[s].coluna === c.id).map((s) => (
                  <span key={s} className={`text-[10px] px-2 py-0.5 rounded-full border ${STATUS[s].cor}`}>{STATUS[s].rotulo}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs">Borda <span className="text-red-300">vermelha</span> no cartão = alerta urgente (free time acabando, pagamento vencido, ETA vencido). Borda <span className="text-amber-300">amarela</span> = atenção.</p>
      </Secao>

      <Secao titulo="Avisos automáticos (sininho)" icone={Bell}>
        <ul className="list-disc pl-5 space-y-1">
          <li>Free time acaba em 3 dias ou menos — devolver o container antes da demurrage.</li>
          <li>ETA previsto passou e o ETA real está vazio; chegada nos próximos 7 dias.</li>
          <li>Pedido esperando aprovação do dono há mais de 2 dias úteis; aprovado e não enviado ao agente.</li>
          <li>PI não chegou em 3 dias úteis; produção sem atualização há 15 dias; ETD previsto vencido.</li>
          <li>Pagamento vencido ou vencendo; custos não lançados 5 dias úteis depois da DI; encerramento com pendências.</li>
        </ul>
        <p className="text-xs text-dark-500">Os avisos saem todo dia às 7h para quem tem acesso às Importações. Cada processo também tem as mensagens prontas para colar no grupo "Importações – Dono".</p>
      </Secao>

      <Secao titulo="Incoterms" icone={Ship}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase text-dark-500 text-left">
              <th className="py-1">Termo</th>
              <th className="py-1">Fornecedor entrega</th>
              <th className="py-1">Nós pagamos</th>
              <th className="py-1">No CRM</th>
            </tr>
          </thead>
          <tbody>
            {INCOTERMS.map((i) => (
              <tr key={i.id} className="border-t border-dark-700 align-top">
                <td className="py-1.5 font-semibold text-dark-100">{i.id}</td>
                <td className="py-1.5">{i.entrega}</td>
                <td className="py-1.5">{i.voce}</td>
                <td className="py-1.5 text-xs text-dark-400">{i.naPlanilha}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Secao>

      <Secao titulo="Como o custo de entrada é calculado" icone={Calculator}>
        <ol className="list-decimal pl-5 space-y-1">
          <li><b>Mercadoria em reais</b> = total dos itens (US$) × câmbio da DI.</li>
          <li><b>Valor aduaneiro</b> = (mercadoria + frete internacional + seguro) × câmbio da DI.</li>
          <li><b>Impostos no custo</b> = II + os impostos que <i>não</i> viram crédito. Hoje todas as empresas creditam IPI, PIS, COFINS e ICMS, então só o II entra.</li>
          <li><b>Custo total</b> = valor aduaneiro + impostos no custo + despesas no Brasil (porto, armazenagem, despachante, frete interno, outras).</li>
          <li><b>Fator</b> = custo total ÷ mercadoria em reais. <b>Custo da peça</b> = preço US$ × câmbio da DI × fator.</li>
        </ol>
        <div className="rounded-xl border border-dark-700 bg-dark-900/50 p-3 text-xs">
          <p className="text-dark-200 font-semibold mb-1">Exemplo do manual</p>
          <p>Mercadoria US$ 20.000 · câmbio 5,00 · frete + seguro + impostos + despesas. Sem considerar créditos: custo total R$ 169.406, fator 1,6958. Considerando IPI/PIS/COFINS/ICMS como crédito: fator 1,3064 — a mesma peça de US$ 22,68 sai por R$ 148,14 em vez de R$ 192,30.</p>
        </div>
        <p className="text-xs text-dark-500">Em CFR/CIF o frete já está no preço da PI: não lance o frete de novo (o CRM avisa). Em EXW, lance também os custos dentro da China.</p>
      </Secao>

      <Secao titulo="Glossário" icone={BookA}>
        <dl className="grid md:grid-cols-2 gap-x-6 gap-y-2">
          {GLOSSARIO.map(([t, d]) => (
            <div key={t}>
              <dt className="text-dark-100 font-medium">{t}</dt>
              <dd className="text-xs text-dark-400">{d}</dd>
            </div>
          ))}
        </dl>
      </Secao>
    </div>
  )
}

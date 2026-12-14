// Datas do ano fora do módulo de Marketing — pro RH (permissão
// 'datas_do_ano'), João 2026-12-14. A tela é a mesma da aba do Marketing.
import AbaDatas from './marketing/AbaDatas'

export default function DatasDoAno() {
  return (
    <div className="p-4 md:p-6 space-y-4">
      <div>
        <h1 className="text-3xl font-bold text-dark-100">Datas do ano</h1>
        <p className="text-sm text-dark-400">Aniversários, tempo de casa, feriados e datas comemorativas. É o mesmo calendário do Marketing.</p>
      </div>
      <AbaDatas />
    </div>
  )
}

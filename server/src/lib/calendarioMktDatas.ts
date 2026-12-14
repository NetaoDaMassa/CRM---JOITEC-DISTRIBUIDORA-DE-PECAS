// Datas do ano pro calendário do marketing (conferidas em 2026-12-11: mLabs
// 2027, calendarr.com, datascomemorativas.me, ABComm, MundoLogística).
// As móveis saem da regra, então valem pra qualquer ano.
import { FERIADOS_EXTRAS, pascoa } from './dataBr.js'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const somar = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000)
/** n-ésimo dia da semana do mês (dow 0=domingo). */
const enesimo = (ano: number, mes: number, dow: number, n: number) => {
  const p = new Date(Date.UTC(ano, mes - 1, 1))
  return new Date(Date.UTC(ano, mes - 1, 1 + ((dow - p.getUTCDay() + 7) % 7) + (n - 1) * 7))
}

export type DataDoAno = { slug: string; data: string; titulo: string; tipo: 'comemorativa' | 'funcao'; publico?: string; obs?: string; grande?: boolean; texto: string }

export function datasDoAno(ano: number): DataDoAno[] {
  const pas = pascoa(ano)
  const gracas = enesimo(ano, 11, 4, 4)
  const L: DataDoAno[] = []
  const c = (slug: string, data: string | Date, titulo: string, texto: string, x: Partial<DataDoAno> = {}) =>
    L.push({ slug, data: typeof data === 'string' ? `${ano}-${data}` : iso(data), titulo, texto, tipo: 'comemorativa', ...x })
  const f = (slug: string, data: string | Date, titulo: string, publico: string, texto: string, x: Partial<DataDoAno> = {}) => c(slug, data, titulo, texto, { tipo: 'funcao', publico, ...x })
  const G = { grande: true }

  // ── Comemorativas e feriados ──
  c('ano-novo', '01-01', 'Ano Novo', `Feliz ${ano}! Que seja um ano de muita saúde, união e conquistas para toda a família Grupo Odin.`, G)
  c('janeiro-branco', '01-04', 'Janeiro Branco (saúde mental)', 'Janeiro Branco: cuidar da mente também é cuidar de você. Precisou conversar? Conte com a gente.', { obs: 'Campanha do mês todo; a data marca o começo.' })
  c('carnaval', somar(pas, -47), 'Carnaval', 'Bom Carnaval para quem é da folia e bom descanso para quem é do sofá! Aproveite com responsabilidade.', { obs: 'Confirmar se a empresa folga (ponto facultativo).' })
  c('mulher', '03-08', 'Dia Internacional da Mulher', 'Hoje celebramos a força, a competência e a dedicação de todas as mulheres do Grupo Odin. Obrigado por tudo o que vocês constroem com a gente!', { ...G, publico: 'Mulheres da equipe e clientes' })
  c('joinville', '03-09', 'Aniversário de Joinville', 'Parabéns, Joinville! A cidade que faz parte da nossa história.', { obs: 'Feriado municipal.' })
  c('consumidor', '03-15', 'Dia do Consumidor', 'Dia do Consumidor: hoje o nosso cliente é ainda mais especial. Capriche no atendimento!', { ...G, obs: 'Data forte de vendas para o e-commerce.' })
  c('agua', '03-22', 'Dia Mundial da Água', 'Dia Mundial da Água: cada gota conta. Bom gancho para falar da linha verde de PPR.', { publico: 'Odin Tubos e Conexões' })
  c('sexta-santa', somar(pas, -2), 'Sexta-feira Santa', 'Uma Sexta-feira Santa de paz e reflexão para você e sua família.', { obs: 'Feriado nacional.' })
  c('pascoa', pas, 'Páscoa', 'Feliz Páscoa! Que seja um tempo de renovação, esperança e muito chocolate com quem você ama.', G)
  c('tiradentes', '04-21', 'Tiradentes', 'Bom feriado de Tiradentes! Bom descanso para toda a equipe.', { obs: 'Feriado nacional.' })
  c('trabalhador', '05-01', 'Dia do Trabalhador', 'Feliz Dia do Trabalhador! Obrigado a cada um que faz o Grupo Odin acontecer todos os dias.', G)
  c('maes', enesimo(ano, 5, 0, 2), 'Dia das Mães', 'Feliz Dia das Mães! Nosso carinho e admiração a todas as mães da família Grupo Odin.', { ...G, publico: 'Mães da equipe e clientes' })
  c('industria', '05-25', 'Dia da Indústria', 'Dia da Indústria: orgulho de fazer parte de quem movimenta o Brasil.', { ...G, publico: 'Clientes da indústria, todas as marcas' })
  c('corpus', somar(pas, 60), 'Corpus Christi', 'Bom Corpus Christi a todos!', { obs: 'Confirmar se a empresa folga e se emenda a sexta.' })
  c('meio-ambiente', '06-05', 'Dia Mundial do Meio Ambiente', 'Dia Mundial do Meio Ambiente: pequenas atitudes no trabalho fazem uma grande diferença.')
  c('namorados', '06-12', 'Dia dos Namorados', 'Feliz Dia dos Namorados para todos os casais da equipe!')
  c('sao-joao', '06-24', 'São João / Festa Junina', 'Arraiá do Grupo Odin: feliz São João, sô!', { obs: 'Se for ter festa junina, ajuste a data.' })
  c('homem', '07-15', 'Dia do Homem', 'Feliz Dia do Homem a todos os colegas do Grupo Odin!')
  c('amigo', '07-20', 'Dia do Amigo', 'Feliz Dia do Amigo! Trabalhar com gente boa faz toda a diferença.')
  c('avos', '07-26', 'Dia dos Avós', 'Feliz Dia dos Avós! Um abraço especial nos avós da nossa equipe.')
  c('pais', enesimo(ano, 8, 0, 2), 'Dia dos Pais', 'Feliz Dia dos Pais! Nossa homenagem a todos os pais da família Grupo Odin.', { ...G, publico: 'Pais da equipe e clientes' })
  c('setembro-amarelo', '09-01', 'Setembro Amarelo', 'Setembro Amarelo: falar é a melhor solução. Se precisar, peça ajuda. O CVV atende 24 horas pelo 188.', { obs: 'Campanha do mês todo.' })
  c('independencia', '09-07', 'Independência do Brasil', 'Bom 7 de Setembro!', { obs: 'Feriado nacional.' })
  c('cliente', '09-15', 'Dia do Cliente', 'Feliz Dia do Cliente! Hoje é dia de agradecer a quem faz tudo isso valer a pena. Mande um recado para os seus.', { ...G, publico: 'Todos os clientes' })
  c('outubro-rosa', '10-01', 'Outubro Rosa', 'Outubro Rosa: o autocuidado salva vidas. Faça seus exames e lembre quem você ama.', { obs: 'Campanha do mês todo.' })
  c('criancas', '10-12', 'Dia das Crianças', 'Feliz Dia das Crianças! Que tal uma foto de quando você era pequeno?', { ...G, obs: 'Mesmo dia do feriado de Nossa Senhora Aparecida.' })
  c('novembro-azul', '11-01', 'Novembro Azul', 'Novembro Azul: homem que se cuida vive mais. Marque seus exames.', { obs: 'Campanha do mês todo.' })
  c('finados', '11-02', 'Finados', 'Um dia de saudade e de boas lembranças.', { obs: 'Feriado nacional. Tom respeitoso.' })
  c('republica', '11-15', 'Proclamação da República', 'Bom 15 de Novembro!', { obs: 'Feriado nacional.' })
  c('consciencia-negra', '11-20', 'Dia da Consciência Negra', 'Dia da Consciência Negra: respeito e igualdade todos os dias.', { obs: 'Feriado nacional.' })
  c('black-friday', somar(gracas, 1), 'Black Friday', 'É Black Friday! Bora bater recorde hoje, time!', { ...G, publico: 'Todas as marcas e e-commerce' })
  c('cyber-monday', somar(gracas, 4), 'Cyber Monday', 'Cyber Monday: última chance das ofertas. Vamos com tudo!', { publico: 'E-commerce' })
  c('vespera-natal', '12-24', 'Véspera de Natal', 'Boa véspera de Natal! Obrigado por mais um ano juntos.')
  c('natal', '12-25', 'Natal', 'Feliz Natal! Muita paz, saúde e união para você e toda a sua família.', { ...G, obs: 'Confirmar as férias coletivas: se a equipe já estiver fora, adiante o recado.' })
  c('reveillon', '12-31', 'Véspera de Ano Novo', 'Boas festas e um feliz ano novo para todos nós!')

  // ── Datas de função / profissão ──
  f('publicitario', '02-01', 'Dia do Publicitário', 'Marketing', 'Hoje é o dia de quem transforma ideia em resultado. Parabéns, time de Marketing!')
  f('servicos-gerais', '02-22', 'Dia do Auxiliar de Serviços Gerais', 'Limpeza / Zeladoria', 'Hoje é o dia de quem cuida do nosso espaço todos os dias. Muito obrigado!')
  f('ecommerce', '03-12', 'Dia do E-commerce', 'E-commerce', 'Parabéns ao time de E-commerce, que vende enquanto o Brasil dorme!')
  f('contabilidade', '04-25', 'Dia do Profissional da Contabilidade', 'Financeiro', 'Parabéns ao time Financeiro, que mantém tudo no azul!', { obs: 'O Financeiro não tem um dia oficial; esta é a data mais próxima. Mude a data se preferir.' })
  f('design', '04-27', 'Dia Mundial do Design Gráfico', 'Designers', 'Parabéns a quem deixa tudo mais bonito por aqui!', { obs: 'No Brasil também se comemora em 05/11.' })
  f('marketing', '05-08', 'Dia do Profissional de Marketing', 'Marketing', 'Parabéns ao nosso time de Marketing!')
  f('rh', '06-03', 'Dia do Profissional de RH', 'RH', 'Parabéns ao nosso RH, que cuida de quem faz a empresa!')
  f('eng-mecanico', '06-05', 'Dia do Engenheiro Mecânico', 'Clientes engenheiros', 'Parabéns aos engenheiros mecânicos!', { obs: 'Bom para as redes da Odin Compressores e da Odin Automação.' })
  f('logistica', '06-06', 'Dia do Profissional de Logística', 'Logística / Expedição', 'Parabéns ao time de Logística: sem vocês nada chega!')
  f('gestor-comercial', '06-17', 'Dia do Gestor Comercial', 'Gerentes e coordenadores de vendas', 'Parabéns aos nossos gestores comerciais!', { obs: 'Alguns calendários usam 04/06.' })
  f('social-media', '06-30', 'Dia do Social Media', 'Social media', 'Parabéns a quem faz nossas redes bombarem!')
  f('telemarketing', '07-04', 'Dia do Operador de Telemarketing', 'Vendas por telefone', 'Parabéns a quem não larga o telefone!')
  f('motorista', '07-25', 'Dia do Motorista', 'Motoristas e transportadoras', 'Parabéns aos motoristas que levam o Grupo Odin pelo Brasil!')
  f('almoxarifado', '08-16', 'Dia do Auxiliar de Almoxarifado', 'Estoque', 'Parabéns ao time do Estoque, que acha até agulha no palheiro!', { obs: 'É a data mais próxima para o time do estoque.' })
  f('administrador', '09-09', 'Dia do Administrador', 'Administrativo e gestão', 'Parabéns aos administradores do grupo!')
  f('comprador', '09-19', 'Dia do Comprador', 'Compras', 'Parabéns ao time de Compras!')
  f('contador', '09-22', 'Dia do Contador', 'Contabilidade / Financeiro', 'Parabéns aos contadores!')
  f('tecnico-industrial', '09-23', 'Dia do Técnico Industrial', 'Técnicos e clientes da indústria', 'Parabéns aos técnicos industriais!')
  f('encanador', '09-27', 'Dia do Encanador', 'Clientes instaladores (Odin Tubos)', 'Parabéns aos encanadores e instaladores!', { obs: 'Boa para as redes da Odin Tubos e Conexões.' })
  f('secretaria', '09-30', 'Dia da Secretária', 'Administrativo', 'Parabéns a quem organiza tudo!')
  f('vendedor', '10-01', 'Dia do Vendedor e do Representante', 'Vendedores e representantes', 'Hoje é o dia de quem faz o grupo crescer. Parabéns, vendedores!', G)
  f('empreendedor', '10-05', 'Dia do Empreendedor', 'Diretoria e clientes', 'Parabéns a quem acredita e faz acontecer!')
  f('eletricista', '10-17', 'Dia do Eletricista', 'Clientes eletricistas', 'Parabéns aos eletricistas!')
  f('ti', '10-19', 'Dia do Profissional de TI', 'TI / sistemas', 'Parabéns a quem mantém tudo funcionando!')
  f('comerciario', '10-30', 'Dia do Comerciário', 'Loja, balcão e assistentes comerciais', 'Parabéns aos comerciários: loja, balcão e assistentes!')
  f('qualidade', enesimo(ano, 11, 4, 2), 'Dia Mundial da Qualidade', 'Qualidade', 'Parabéns ao time da Qualidade!', { obs: 'Segunda quinta-feira de novembro.' })
  f('seguranca', '11-27', 'Dia do Técnico de Segurança do Trabalho', 'Segurança do trabalho', 'Segurança em primeiro lugar, todos os dias!')
  f('engenheiro', '12-11', 'Dia do Engenheiro', 'Engenheiros', 'Parabéns aos engenheiros!')
  f('mecanico', '12-20', 'Dia do Mecânico', 'Mecânicos', 'Parabéns aos nossos mecânicos, que fazem tudo voltar a funcionar!', G)
  return L
}

// Feriados pra pontuar no calendário (João, 2026-12-11). Só informa: NÃO mexe
// em dia útil/meta (isso é dataBr.ts). "confirmar" = ponto facultativo, a
// empresa decide. SC: a data estadual (11/08) passa pro domingo, sem folga.
export type Feriado = { data: string; nome: string; tipo: 'nacional' | 'municipal' | 'confirmar' | 'empresa' }
export function feriadosDoAno(ano: number): Feriado[] {
  const pas = pascoa(ano)
  const L: Feriado[] = [
    { data: `${ano}-01-01`, nome: 'Ano Novo', tipo: 'nacional' },
    { data: iso(somar(pas, -48)), nome: 'Segunda de Carnaval', tipo: 'confirmar' },
    { data: iso(somar(pas, -47)), nome: 'Terça de Carnaval', tipo: 'confirmar' },
    { data: iso(somar(pas, -46)), nome: 'Quarta-feira de Cinzas', tipo: 'confirmar' },
    { data: `${ano}-03-09`, nome: 'Aniversário de Joinville', tipo: 'municipal' },
    { data: iso(somar(pas, -2)), nome: 'Sexta-feira Santa', tipo: 'nacional' },
    { data: `${ano}-04-21`, nome: 'Tiradentes', tipo: 'nacional' },
    { data: `${ano}-05-01`, nome: 'Dia do Trabalhador', tipo: 'nacional' },
    { data: iso(somar(pas, 60)), nome: 'Corpus Christi', tipo: 'confirmar' },
    { data: `${ano}-09-07`, nome: 'Independência do Brasil', tipo: 'nacional' },
    { data: `${ano}-10-12`, nome: 'Nossa Senhora Aparecida', tipo: 'nacional' },
    { data: `${ano}-11-02`, nome: 'Finados', tipo: 'nacional' },
    { data: `${ano}-11-15`, nome: 'Proclamação da República', tipo: 'nacional' },
    { data: `${ano}-11-20`, nome: 'Consciência Negra', tipo: 'nacional' },
    { data: `${ano}-12-25`, nome: 'Natal', tipo: 'nacional' },
  ]
  for (const d of FERIADOS_EXTRAS) if (d.startsWith(`${ano}-`)) L.push({ data: d, nome: d.slice(5, 7) === '12' ? 'Férias coletivas' : 'Sem expediente', tipo: 'empresa' })
  return L.sort((a, b) => a.data.localeCompare(b.data))
}

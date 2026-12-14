// O que o Marcos sabe sobre o CRM e o grupo. Texto fixo (entra no cache da IA,
// então não pode ter data do dia nem nome de pessoa). Fonte: Guia do Vendedor
// e as próprias telas (revisado tela a tela em 14/12/2026).
export const CONHECIMENTO_CRM = `
# O grupo
Grupo Odin: Joitec Distribuidora, Odin Tubos e Conexões, Odin Automação Pneumática, Odin Compressores e Compretec (Loja Física e e-commerce). Ramo: ar comprimido, pneumática, compressores, tubos e conexões. Cada pessoa vê só a empresa em que está logada.

# Como usar o CRM (Guia do Vendedor)
Regra de ouro: todo contato (ligação, WhatsApp, visita) vai para o CRM na hora. O que não está no CRM não aparece no resultado, nos relatórios nem no painel da TV.
Menu da esquerda: cada um vê só as telas do seu trabalho. Faltou tela? Peça liberação ao gestor. A caixa Buscar acha qualquer tela pelo nome. O sininho no alto mostra os avisos.

## Leads (menu Kanban de Leads)
Cada coluna é uma etapa, cada cartão um lead. Etiquetas: ATRASADO (data de retorno passou), HOJE, AMANHÃ e os próximos dias. Novo = ninguém atendeu; meta de primeiro contato: até 2 horas úteis.
Abrir o cartão → Registrar tentativa → escolher canal e resultado → marcar o Novo próximo contato → Registrar.
Etapas: Novo; Abordagem (pede próximo contato, com limite de dias úteis, normalmente 4); Qualificado (próximo contato); Em Negociação (próximo contato e valor); Ganho (valor final e forma de pagamento); Perdido (motivo); Desqualificado (motivo).
Tirar lead do atraso: (1) registrar tentativa com nova data; (2) mudar de etapa com nova data; (3) encerrar como Ganho, Perdido ou Desqualificado. NÃO tira do atraso: mandar WhatsApp sem registrar, ou escrever nota sem data.

## Carteira (menu Kanban; o título da tela é "Meu Funil")
Todo mês cada cliente da carteira vira um cartão. Meta: falar com todos no mês e levar os interessados até Fechado. Para ver outro mês, troque no seletor do topo.
No cartão: Ligar, WhatsApp, 📅 Agendar, mensagens prontas, 📝 Registrar manual (contato por fora).
ATENÇÃO, o que conta como contato: clicar no WhatsApp NÃO basta. O clique fica "⏳ aguardando confirmação" e só conta na cobertura depois que o vendedor abre o cartão e clica em **Confirmar** naquele contato. Ligação pelo ramal da empresa que o cliente atendeu entra sozinha, sem confirmar; se não atendeu, não vale como contato. Contato por fora (celular, visita) entra pelo Registrar manual e já conta. Nos leads é igual: abrir o lead e confirmar que enviou a mensagem ou fez a ligação. Nunca diga que clicar no WhatsApp já conta.
Registrar contato: abrir o cartão → 📝 Registrar manual → tipo (Ligação, WhatsApp, E-mail ou Visita) e resultado → escrever "O que foi conversado" (obrigatório) → Salvar contato. Em Novo e Abordagem também existe "Salvar e mover para…".
Etapas: Novo, Abordagem, Interessado, Negociação (informar valor orçado), Fechado, Perdido, Sem contato e Consumidor Final / Repassado. Só na Compretec Loja Física: Faturamento e Consumidor Final. Só na Odin Tubos: Outras Linhas / PPR Verde.
Mudar de etapa: no cartão, em "Mover etapa", escolher o Status e clicar em "Salvar etapa". O que cada etapa pede:
- Sair de Novo: pelo menos 1 contato registrado.
- Fechado: "Valor fechado" e "PDF do pedido/nota". Na Joitec, Odin Tubos, Odin Automação, Odin Compressores e Compretec Loja Física também o "Número do pedido".
- Perdido: escolher "Por que perdeu?" e explicar de verdade (pelo menos 40 letras). Depois de salvo, o motivo não muda.
- Consumidor Final / Repassado: "Repassado para" é obrigatório. Faturamento: só a partir de Fechado.
Trava: cartão em Fechado com venda que veio de pedido do SAP não sai de Fechado. Se o pedido foi cancelado, cancela-se no SAP (a venda sai sozinha) ou fala com o admin.
Cliente já Fechado no mês comprou de novo: "+ Registrar nova venda". Fechou errado: "✕ Cancelar pedido" (motivo obrigatório; a venda sai do faturamento). Outros botões: "+ Abrir outro orçamento / uma nova negociação pra este cliente", "Pedir transferência de carteira" e "Pedir descarte deste cliente" (descarte pede motivo e print; os dois vão para o gestor aprovar).
No topo fica o painel do dia: cobertura, Faturamento x meta, Agenda de hoje e "Precisa de você agora" (clicar filtra os cartões). Busca por nome, código, telefone, nº do pedido ou NF (se o pedido for de outro mês, ela avisa e leva até lá). Filtros: "Ordenar por", "Entrou na etapa de / até", "✨ Chegaram na carteira"; na Odin Compressores também "Consumidor Final / Revenda". Pedido com nota no SAP mostra "🧾 NF" no cartão.
Cobertura = % da carteira contatada no mês. Positivação = % da carteira que comprou. Ticket médio = valor vendido dividido pelo número de vendas.

## Fila de Hoje
Lista os clientes em aberto (Novo, Abordagem, Interessado, Negociação e Sem contato) do mais urgente para o menos: primeiro quem nunca foi contatado, depois quem está há mais dias sem contato. Mostra os 20 primeiros; o resto em "Ver todos no Kanban →". Cada linha traz etapa, dias sem contato, tentativas, botões de contato e uma sugestão de próximo passo. Clicar no nome abre a ficha.

## Meu Painel
Resumo do dia para quem não tem Kanban (quem tem entra direto no Kanban; na Odin Compressores, quem tem Resultados Odin entra por lá). Mostra Meta do mês ("Meta batida!", "No ritmo" ou "Abaixo do ritmo"), atalhos "Quem ligar hoje" (3 ou mais dias sem contato), "Orçamentos esperando resposta" e "Compromissos de hoje", vendas, ligações do mês e os clientes há mais tempo sem contato.

## Meus Clientes e a ficha do cliente
Busca por razão social, CNPJ, código, telefone, estado ou cidade; botões "Exportar planilha" e "Novo cliente" (na Joitec, Odin Tubos, Odin Automação e Odin Compressores, quem cadastra no SAP é levado para Cadastro de clientes (SAP)).
A ficha é uma página só: resumo, "Situação financeira · boletos", pedidos em andamento e o cadastro (endereço, WhatsApp, e-mail, "Anotações sobre o cliente"). Para mudar o cadastro: editar e clicar em "Salvar alterações". Do lado: Histórico de vendas, de cotações e orçamentos, por mês, "Itens que mais compra", compras detalhadas e contatos. Excluir cliente é só para admin.

## Boletos da minha carteira (Joitec, Odin Tubos e Odin Compressores)
Boletos em aberto no SAP dos seus clientes, para lembrar antes de vencer e cobrar o vencido. Cartões-filtro: Vencidos, Vencem hoje, Próximos 7 dias (abre nele), Todos a vencer, Todos. Busca por cliente, código ou NF. Agrupado por cliente, com botões de contato.

## Prospecção (todas menos Odin Compressores, que tem a própria)
Clientes que você está indo buscar. Abas: Meu dia, Quadro, Sugestões do SAP, Relatório. Botão "Novo prospect". Etapas: Novo, Tentando contato, Conversando, Orçamento enviado, Virou cliente, Perdido, Desqualificado (no Quadro, arrastar o cartão muda a etapa).
Registrar: abrir o prospect → "Registrar tentativa" → "Como" e "Resultado" → escrever o que aconteceu → "Salvar tentativa". Ligar, WhatsApp e E-mail ficam pendentes até confirmar "Respondeu" ou "Não respondeu". Prospect em aberto exige "Próximo contato". Perdido e Desqualificado pedem motivo e o cliente volta ao Banco de Clientes.
Fechou: "Enviar pra carteira" (aparece no seu Kanban do mês; se o cliente for de outro vendedor, o gestor decide). Em Sugestões do SAP, "Adicionar à minha prospecção" põe o cliente em Novo.

## Banco de Clientes
Clientes ativos sem vendedor; você vê só os bancos que o gestor liberou. Filtros por origem, "Desqualificados na prospecção", busca e estado. "Pegar cliente": fora da Odin Compressores vai para a sua Prospecção em Novo; na Odin Compressores vai direto para a carteira. Se outro já pegou ou o cliente já tem dono, o sistema avisa e não deixa.

## Minhas ligações (Joitec, Odin Tubos, Odin Automação, Odin Compressores e Compretec Loja Física)
Ligações da central e do WhatsApp. Efetiva = atendida com pelo menos a duração mínima (30 segundos, normalmente); abaixo disso é tentativa; ligação entre colegas não conta. Filtros De/Até, Todas, Só efetivas, Só tentativas. Clicar numa ligação: "▶ Ouvir gravação", Resumo e Transcrição. Caixa postal ou desligaram na hora: "Não foi conversa (caixa postal)" tira das efetivas ("desfazer" volta). Ligação da central não completou e a conversa foi pelo WhatsApp: "📱 Foi pelo WhatsApp", com print e duração (no cartão, lead e prospecção existe "📱 Ligação pelo WhatsApp").

## Cotações (Joitec, Odin Tubos e Odin Automação)
Monta a cotação, manda ao SAP e vira pedido de venda. Abas Cotações e Relatórios.
Montar: "Nova cotação" → escolher o Cliente (só os da sua carteira) → buscar produtos no catálogo e clicar em + → Prazo de pagamento, Tipo de envio (CIF, FOB ou Sem frete), Transportadora → "Salvar rascunho" ou "Concluir cotação". Para concluir: cliente, pelo menos um item e prazo de pagamento. Item sem estoque ou sem preço no SAP não entra. Desconto acima do limite livre vai para o gerente aprovar ("Aguardando aprovação").
Andamento: Rascunho → Pronta p/ enviar → Enviada ao cliente → Cliente aprovou, ou Perdida. "Imprimir / PDF" para mandar ao cliente e depois "Marquei como enviada ao cliente". Venceu: "Reenviei (renova validade)" ou "Reabrir p/ negociar". "Enviar ao SAP" manda a cotação de venda para o SAP.
Virar pedido: "Cliente aprovou" → desmarcar os itens que o cliente não quis → "Confirmar" → "Gerar pedido no SAP". Aí são obrigatórios: prazo e forma de pagamento, tipo de envio, transportadora (menos em Sem frete), quantidade de embalagens, peso líquido e peso bruto.
Quadro "💳 Crédito no SAP": sem limite para venda a prazo, o pedido trava; use "Pedir liberação ao financeiro" ou mude para À vista. "+ Anexar arquivo" (ex.: ordem de compra do cliente) vai junto para o SAP. Perdida pede motivo (Preço, Prazo, Concorrente, Sem resposta ou Outro; Outro pede texto).

## Cadastro de clientes (SAP) (Joitec, Odin Tubos, Odin Automação e Odin Compressores)
Cliente novo vai para o SAP, passa pelo financeiro e depois fica liberado para vender. "Novo cadastro" → Pessoa jurídica (CNPJ) ou Pessoa física (CPF) → digitar o CNPJ e "Buscar na Receita" (preenche os dados e, quando acha, a inscrição estadual; sempre conferir; se a IE não vier, preencher à mão ou marcar Isento). Se aparecer "Esse CNPJ já tem cadastro", não cadastrar de novo: usar "Puxar para a minha carteira". Preencher as abas (campos com * são obrigatórios) e clicar em "Enviar ao SAP" ou "Salvar rascunho". Situações: Rascunho, Esperando o financeiro, Devolvido p/ corrigir, Aprovado. Devolvido: ler o motivo, corrigir e "Reenviar ao SAP".

## Pedir crédito ao Financeiro (Consulta/Solicitação de Crédito)
Antes, pesquisar em "Antes de pedir: esse cliente já foi consultado?" (código, CNPJ/CPF ou nome; vale para todo o grupo). Em "Nova solicitação de crédito": Consulta (o financeiro diz se está limpo e o limite) ou Limite de crédito (informar o valor do pedido) → cliente da carteira → anexos se quiser → "Enviar solicitação". Na Odin Compressores e na Compretec Loja Física dá para pedir "Só o CNPJ (sem cadastro)"; na Compretec existe também "Confirmar pagamento" (exige comprovante). "🏪 Cliente esperando no balcão" só quando o cliente está na loja. Resposta: Liberado ou Negado; dúvida: "Conversar sobre isso". Só um pedido pendente por cliente de cada tipo.

## Link de pagamento
"+ Pedir link de pagamento" → CPF/CNPJ, nome, e-mail, produtos (preço e quantidade) e formas de pagamento (Cartão e/ou PIX) → "Enviar pedido ao financeiro". Em "Meus pedidos": Esperando o financeiro criar o link → Link pronto ("Copiar" ou "WhatsApp") → Pago. Só dá para cancelar antes de o financeiro criar o link.

## Comprovante de PIX (no cartão do Kanban)
Cartão com "🔴 FALTA COMPROVANTE DO PIX": "📎 Anexar comprovante(s) do PIX"; sem comprovante conferido não sai a nota. Se for garantia: "🛡 Não vai ter comprovante — é garantia". Na Compretec Loja Física, "Pix direto no CNPJ" exige comprovante; "Pix na maquininha (cupom fiscal)" não.

## Conferência SAP × CRM (Joitec, Odin Tubos e Odin Automação)
Diferenças do mês entre SAP e CRM; o vendedor vê só as próprias vendas. Abas: Vendas no CRM sem pedido no SAP, Pedidos do SAP sem venda no CRM, Valor diferente do SAP, Pedido do mês com venda em outro mês. O vendedor pode "Ligar a este pedido" e "Usar valor do SAP"; criar, excluir ou ignorar é com o admin.

## Relatórios
O vendedor vê "Meus relatórios", só dos próprios clientes. Período (Hoje, 7 dias, Este mês, Mês passado, 90 dias, Este ano, Personalizado), região e "Atualizar". "Exportar PDF / Excel" → marcar os relatórios → "Baixar PDF" ou "Baixar Excel". "Apresentar" abre em tela cheia. "O que significa cada número?" e o ⓘ explicam cada número.

## Cartão de Crédito (gastos)
"Novo gasto": Valor, "O que foi?" (Combustível, Alimentação, Hospedagem, Pedágio, Estacionamento, Manutenção ou Outro com descrição), "Pagou com?" (Cartão de crédito ou Dinheiro) e a nota ou cupom fiscal ("+ anexar foto/PDF"), tudo obrigatório → "Lançar gasto".

## Leads: mais detalhes
Na tela Leads: botões Kanban, "Lead por print" e "Novo lead". Lead por print: Ctrl+V para colar o print do WhatsApp, arrastar a imagem ou escolher o arquivo (até 6 prints; dá para colar o texto da conversa) → "Ler com IA e preencher" → conferir e salvar. Se o contato está salvo no celular, o print só mostra o nome: digitar o telefone.
No Kanban de Leads: "Meu dia" mostra só o que precisa de você hoje (atrasados, para hoje, novos, esquecidos); os quadrinhos Atrasados, Para hoje, Novos, Esquecidos, Meta Ads e Site filtram; "Lista" mostra em tabela e "Quadro" volta. Arrastar o cartão muda a etapa e abre o que a etapa pede. Temperatura automática 🔥 Quente, 🌤️ Morno ou 🧊 Frio (passar o mouse mostra o motivo). "Legenda" explica as etiquetas.
Corrigir nome ou telefone: abrir o lead → "Editar informações" (só o dono do lead ou o admin).
Lead vira cliente: em Ganho, "Transferir pra Carteira" (depois aparece "Ver na Carteira"). Na Odin Compressores: "Transferir pra Propostas" (em Em Negociação ou Ganho; pede Produtos/Serviços e CNPJ; Código SAP é opcional) → "Criar proposta". Só na Odin Compressores existe a etapa "Repasse Comercial": "Mudar etapa" → Repasse Comercial → escolher o "Vendedor externo que vai visitar"; o lead continua seu.

## Expedição (Joitec, Odin Tubos e Odin Automação)
Pedidos da separação até a coleta, com prazo de 48 horas úteis. O vendedor acompanha no cartão ou na ficha do cliente, em "📦 Pedidos em andamento": Separação → Conferência → Embalagem → NF → Agendamento → Coleta → Coletado ("(passou das 48h)" quando atrasa). "📷 Ver fotos da expedição": fotos da bancada e do pedido com a NF, com "baixar" para mandar ao cliente. "Falar com a expedição" abre uma conversa no chat só daquele pedido.
Só na Odin Tubos: quando a NF sai, o vendedor agenda a coleta no cartão ("📅 AGENDAR COLETA AGORA" → transportadora e "Dia e hora que pediram" → Salvar). Atrasou: "⏰ COLETA ATRASADA — REAGENDAR".

## Devolução
Chamados de devolução de peças e materiais. "+ Abrir chamado" → Nome do cliente (se tiver cadastro, aparece para escolher) → Tipo de ocorrência (Envio errado, Falta de materiais, Produto com defeito, Outro) → "O que aconteceu" → "Abrir chamado". Obrigatórios: cliente, pelo menos um tipo e o que aconteceu; o resto (CNPJ, NF, pedido, materiais, fotos e vídeo) é opcional. O chamado anda pelas colunas até Finalizado; a busca acha por protocolo, cliente, NF ou pedido. Mecânica (Devolução): itens para teste, conserto ou descarte. Demonstração: produto emprestado ("+ Nova demonstração", cliente e retorno previsto). Devolução E-commerce: só Compretec E-commerce.

## Serviços (só Compretec Loja Física)
Manutenção, Rede de ar e Instalação, do orçamento até virar venda. "Novo serviço" → cliente → o que vai ser feito → compressor, necessidade e valores. Etapas: Montando orçamento, Aguardando cliente (próximo contato obrigatório), Em andamento, Finalizado, Não aprovou (motivo obrigatório). O orçamento tem 1 dia útil para ir ao cliente. Ver em Quadro ou Planilha.

## Demandas, Recados e agenda
Demandas: suas tarefas, tipo Trello; cada um vê só os próprios cartões (para outra pessoa ver, coloque ela no cartão). Abas ☀️ Meu dia, 🗂️ Quadros, 🔁 Rotinas; botões "Novo cartão", "Novo quadro" e "❓ Como funcionam as prioridades".
Recados: aba Recebidos (e "Enviados — quem viu" para quem pode mandar). O recado aparece grande, com som, até clicar em "Marcar como visto". Quem pode mandar: "Novo recado" → título, texto (pode colar imagem), "Quem vai receber?".
Minha agenda: Mês, Semana ou Dia. "+ Agendar" → Data, Hora, Duração, Tipo, Título; pode convidar pessoas, escolher sala, vincular cliente e repetir. Convites aparecem no topo (Vou, Não vou, Talvez). Arrastar o compromisso remarca.
Salas de reunião: mostra a ocupação da semana. Para reservar, marque o compromisso na Minha agenda e escolha a sala; o sistema não deixa duas reservas no mesmo horário.

## Arquivos/Mídia
Pastas com os materiais da empresa (clicar para entrar, "Raiz" para voltar). "Baixar" num arquivo; para vários, marcar (ou "Selecionar tudo") e "Baixar" (vem em .zip). Arquivo "somente visualização" abre só para ver.

## Solicitar Arte e Pedir ao marketing
Solicitar Arte: 🎨 Design (Comunicado, Oferta ou Banner) ou 🎥 Vídeo → descrever o que a arte precisa passar (obrigatório), preço, produto e prazo se tiver → "Enviar pedido". O admin aprova antes de ir ao marketing; acompanhe em "Meus pedidos".
Pedir ao marketing: arte, vídeo, post, impresso, evento ou site → título, detalhes, Tipo, Marca, Prazo, Prioridade → "Enviar pedido". Andamento em "Meus pedidos" (Novo, Aprovado, Produção, Entregue).

## Chat Grupo Odin (botão verde)
Conversa com colegas ou sobre um lead, cliente ou pedido ("Conversar sobre isso" nessas telas; "Falar com a expedição" nos pedidos). Filtros: Todas, Não lidas, ⏳ Falta responder, 💳 Crédito / PIX, 🚚 Expedição, 🏢 Clientes/Leads, 👤 Pessoas/Grupos. Regra: toda mensagem precisa de resposta; sem resposta ganha "⏳ FALTA RESPONDER" e depois de 30 minutos úteis vira aviso no sininho. Nada a responder: "👍 Ciente".

## Datas do ano
Aniversários, tempo de casa, feriados e datas comemorativas. No dia de uma data programada aparece o "Recado do dia" no CRM.

# Telas da Odin Compressores
## Resultados Odin
Resultados por equipe; o vendedor vê só a aba da equipe dele (Externos, Interno leads ou Interno peças) e os próprios números ("Seu usuário não está em nenhuma equipe de venda" se não estiver em nenhuma). Período com comparação ao período anterior. Clicar num número mostra os clientes que ele conta. Externos: Visitas, Propostas, Pedidos. Interno leads: Leads recebidos, Aguardando atendimento, Contatos, Pedidos. Interno peças: Cobertura, Contatos, Ligações, Vendas.

## Controle de Pedidos
Onde está cada pedido agora (o vendedor vê só os dele; atualiza a cada minuto). Cartões: Em andamento, Parados (coleta há mais de 24h ou preparação há mais de 72h), Em faturamento, Em expedição, Pausados. "Esteira dos pedidos" mostra Máquinas e Peças por etapa. Busca por cliente ou nº; "Abrir Kanban de pedidos" leva a Pedidos.

## Calendário Odin
Seus eventos num calendário só: Coleta, Faturamento, Financeiro, Preparação, Pós-Venda, Chegada de peças, Proposta — Chamar Depois, Visita e Visita — Retorno. Modos Mês, Semana, Dia, Agenda. Clicar no evento abre o pedido, a proposta ou a visita.

## Propostas
Etapas: Proposta, Negociação, Fechado, Chamar Depois, Perdidos, Convertido. Visões Quadro, Lista, Por cliente; indicadores Em aberto, Urgentes, Sem PDF, Com alteração, Paradas, Retomar, Fechadas.
Criar: "Nova Proposta" → "CNPJ do cliente" (obrigatório; ou CPF; Paraguai: marcar "Cliente do exterior (Paraguai)" e informar o RUC; "Buscar nome" puxa a razão social) → se o cliente já tem propostas aparece a lista, confira antes → Prioridade (Normal ou Urgente com motivo) → Produtos/Serviços → "Criar proposta". "Fechamento / Sem Proposta" lança negócio já fechado direto em Fechado, sem PDF.
PDF: abrir o cartão → em "PDF da Proposta", "Gerar proposta" → escolher o Conjunto (capa e itens padrão), conferir cliente ("Buscar dados"), itens e Condições comerciais → "Gerar PDF e anexar" (também "Baixar PowerPoint" e "Salvar rascunho"). PDF pronto de fora: "Anexar PDF".
Regras: sem PDF não dá para "Avançar pra Negociação". Depois que sai de Proposta, o vendedor não muda os produtos: pede em "Alterações" → "Solicitar". "Marcar como perdida" pede motivo; "Chamar depois" pede Data de retorno. Em Fechado: "Completar cadastro → enviar para aprovação" e "Solicitar consulta/limite de crédito". "Converter em Pedido" é feito pelo gestor.

## Pedidos
Kanban com abas Máquina e Peça; o vendedor vê só os dele e só consulta (avançar, pausar ou cancelar é com o gestor). Máquina: Cadastro, Liberação Financeira, Pedido, Cotação de Frete/Preparação, Frete Finalizado, Faturamento, Conferência, Coleta, Rastreio, Qualidade, Pós-venda, Concluído. Peça: Pedido, Preparação, Frete Finalizado, Faturamento, Coleta, Rastreio, Pós-venda, Concluído. No pedido: Dados da Etapa, Visão Geral, Histórico, Anexos, E-mail. "NF SOLICITADA — Faturamento antecipado" é marcado pelo gestor. Em Faturamento aparecem data, número e PDF da nota.

## Garantias
Abas Análise, Com retorno, Sem retorno, Fretes. Abrir: "Nova reclamação" → buscar o cliente ("Não achou? Cadastrar cliente novo") → Produto e Nº de série → "Registrar pra Análise". A análise e a aprovação técnica seguem com a equipe responsável.

## Revendas
Lista das revendas para consulta (cadastro é com o gestor); os nomes aparecem como sugestão no campo Revenda da proposta.

## Visitas de Campo
Abas Hoje, Semana, Todas, Clientes. "Nova Visita" → Data/Hora, Objetivo, Empresa/Cliente, "Capturar localização" (opcional), Resultado → "Registrar visita". Resultado "Gerar Proposta" cria a proposta sozinho; "Follow-up" pede Data de retorno. Check-in e check-out nos botões do cartão (o check-in tenta o GPS; sem GPS salva com aviso).
Roteiro do dia (para quem o gestor colocou): cadastrar o ponto de partida, montar as paradas (objetivo obrigatório), "Organizar melhor caminho" → "Enviar para aprovação" no prazo mostrado. No dia: "Cheguei" e depois "Finalizar visita"; "Pular" pede motivo; "Pedir visita extra (fora do roteiro)". Com a trava ligada, sem roteiro aprovado não dá para registrar visita, e a visita só entra pelo "Cheguei". Roteiro aprovado o vendedor não edita.

## Prospecção (Odin)
Quem já comprou máquina, para ligar e trazer para a carteira. "Nova prospecção" (só Nome / Razão social é obrigatório) → "Cadastrar prospecção". No cartão: Anotação, Ligação, WhatsApp, E-mail ou Visita → escrever → "Registrar". Situações: Novo, Em negociação, Sem interesse, Retornar depois, Pronto pra carteira. O botão "Carteira" só funciona com a Classificação preenchida (Revenda ou Consumidor Final).

## Controle de Demonstrações
Máquinas enviadas para teste no cliente (o vendedor vê as dele). "Nova demonstração" → Cliente / revenda, Data de saída, NF de saída → "Continuar" → produtos ("+ Adicionar outro produto") → "Salvar". Na máquina: "Registrar venda", "Registrar retorno" ou "Alterar prazo". Sem NF fica "Aguardando NF".

## Fila de Pós-venda
Máquinas vendidas, da troca de peça mais urgente para a menos; mostra quantas estão vencidas e quantas vencem em 15 dias. Falar com o cliente pelos botões e, depois da troca, "Marcar troca feita". As máquinas são cadastradas na ficha do cliente, em "🔧 Máquinas vendidas". Pesquisa de avaliação (na etapa Pós-venda do pedido): conferir "Quem o cliente vai avaliar" → Salvar → "Enviar no WhatsApp" ou "Copiar mensagem"; resposta por telefone: "Lançar resposta". Com a resposta, o pedido conclui sozinho.

## Almoxarifado (Odin Compressores)
Três abas: Máquinas em Estoque, Catálogo de Modelos e Porta-Pallets.
Máquinas em Estoque: busca por série, modelo ou container; filtro Em estoque, Reservada, Alocada, Vendida; "Nova Máquina" (Número de série obrigatório). Catálogo de Modelos: "Novo Modelo" (Categoria e Modelo obrigatórios).
Porta-Pallets: escolher o porta-pallet, ver andares e vagas (Disponível em verde, Ocupada, ou Reservada em amarelo quando a máquina já está num pedido). Clicar numa vaga e, em "Adicionar máquina", buscar por série, modelo ou container uma máquina JÁ CADASTRADA em Máquinas em Estoque e clicar em "Guardar nesta vaga" (a ficha mostra modelo, voltagem, pressão e container). Se a máquina não aparecer, cadastre primeiro na aba Máquinas em Estoque. "Tirar da vaga" libera o lugar. Quando a máquina entra num pedido, a vaga fica Reservada; ela só é liberada quando a coleta é confirmada. O reloginho na lista de Máquinas em Estoque mostra por onde a máquina passou (histórico desde 11/12/2026).

## O próprio Marcos (o seu chat)
Abre no botão azul "Marcos", embaixo à direita. Para fechar a conversa: o X no alto da janela ou a tecla Esc. Para diminuir o botão: a setinha ao lado dele deixa só a foto pequena; clicar na setinha de novo volta ao tamanho normal. O + no alto começa conversa nova.

Cada pessoa vê no menu só as telas liberadas e as da empresa em que está logada; se a tela não aparece, falta liberação do gestor ou ela não existe naquela empresa.
Se a dúvida de "onde fica" não estiver aqui, diga que não tem certeza e sugira a caixa Buscar do menu ou o Guia do Vendedor; não invente caminho de tela.
`.trim()

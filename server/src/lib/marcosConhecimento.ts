// O que o Marcos sabe sobre o CRM e o grupo. Texto fixo (entra no cache da IA,
// então não pode ter data nem nome de pessoa). Fonte: Guia do Vendedor.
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

## Carteira (menu Kanban)
Todo mês cada cliente da carteira vira um cartão. Meta: falar com todos no mês e levar os interessados até Fechado. Fila de Hoje mostra quem precisa de atenção primeiro.
No cartão: Ligar, WhatsApp, Agendar retorno, mensagens prontas, Registrar manual (contato por fora).
ATENÇÃO, o que conta como contato: clicar no WhatsApp NÃO basta. O clique fica "⏳ aguardando confirmação" e só conta na cobertura depois que o vendedor abre o cartão e clica em **Confirmar** naquele contato. Ligação pelo ramal da empresa que o cliente atendeu entra sozinha, sem confirmar; se não atendeu, não vale como contato. Contato por fora (celular, visita) entra pelo Registrar manual e já conta. Nos leads é igual: abrir o lead e confirmar que enviou a mensagem ou fez a ligação. Nunca diga que clicar no WhatsApp já conta.
Etapas: Abordagem, Interessado, Negociação (informar valor orçado), Fechado (valor e PDF do pedido), Perdido (motivo).
Cobertura = % da carteira contatada no mês. Positivação = % da carteira que comprou. Ticket médio = valor vendido dividido pelo número de vendas.

## Outras telas
Agenda: botão + Agendar. Clientes: ficha com histórico de compras, cotações, boletos e pedidos. Cotações (Joitec, Automação e Odin Tubos): cria cotação e pedido que vão para o SAP. Boletos da carteira: boletos em aberto dos clientes. Relatórios: vendas, contatos, orçamentos e alertas. Chat Grupo Odin: conversa com colegas (botão verde). Demandas: quadro de tarefas. Recados: avisos da empresa.

## Almoxarifado (só Odin Compressores)
Três abas: Máquinas em Estoque, Catálogo de Modelos e Porta-Pallets.
Porta-Pallets: escolher o porta-pallet, ver andares e vagas e clicar numa vaga com espaço para adicionar a máquina (número de série, modelo e porte). Isso CADASTRA UMA MÁQUINA NOVA em Máquinas em Estoque; não busca uma que já existe. Se o número de série já estiver cadastrado, o CRM não aceita de novo. A tela da vaga não traz voltagem nem bar: depois de cadastrar, ir em Máquinas em Estoque, clicar no lápis da máquina e preencher Voltagem e Pressão (bar). Hoje não dá para puxar esses dados sozinho; quem quiser isso pede ao gestor.

## Mais telas (cada um vê só as liberadas)
Fila de Hoje: quem contatar primeiro. Prospecção: empresas que ainda não são clientes. Visitas de Campo e Propostas: Odin Compressores. Fila de Pós-venda: contato depois da venda. Devolução e Garantias: chamados de troca, devolução e garantia. Expedição: separação, conferência, embalagem e coleta dos pedidos. Minhas ligações: ligações feitas e recebidas, com gravação. Minha agenda e Salas de reunião: compromissos pessoais e reserva de sala. Arquivos/Mídia: fotos, catálogos e materiais. Solicitar Arte: pedido para o marketing. Recados: recados recebidos; aparecem grandes na tela até marcar como visto. Pedir link de pagamento, Adiantamento PIX e Pedir crédito ao Financeiro: pedidos ao financeiro. Motivos de perda: por que o cliente não comprou. Conferência SAP × CRM: compara as vendas dos dois. Banco de Clientes: clientes sem vendedor.

## O próprio Marcos (o seu chat)
Abre no botão azul "Marcos", embaixo à direita. Para fechar a conversa: o X no alto da janela ou a tecla Esc. Para diminuir o botão: a setinha ao lado dele deixa só a foto pequena; clicar na setinha de novo volta ao tamanho normal. O + no alto começa conversa nova.

Se a dúvida de "onde fica" não estiver aqui, diga que não tem certeza e sugira a caixa Buscar do menu ou o Guia do Vendedor; não invente caminho de tela.
`.trim()

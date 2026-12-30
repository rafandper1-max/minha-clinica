# Roteiro de melhorias

Cada fase só começa quando a anterior está em uso real na clínica piloto. Cada fase vira uma versão (`v0.N.0`) que é atualizada em todos os clientes. Prazos estimados para 1 desenvolvedor com apoio de IA.

## Fase 1 · MVP (v0.1) — entregue neste repositório

Pacientes, responsáveis, convênio e carteirinha · agenda por sala e profissional sem conflitos · sessões recorrentes · jornada (chegada, início, fim) · faltas, encaixes e reagendamentos · painel de faltas com impacto financeiro · 7 perfis · auditoria imutável · instaladores Docker, HTTPS e backup.

### Fase 1 profissional (v0.2) — entregue

- [x] Agenda visual: dia/semana/mês, colunas por profissional ou sala, cores, arrastar para remarcar, clicar para agendar
- [x] Configurações completas: editar e desativar (sem apagar) usuários, profissionais, salas, serviços/preços, convênios, especialidades
- [x] Edição e desativação de paciente; auditoria do antes e depois com filtros
- [x] Importação de pacientes, histórico e agenda por planilha Excel/CSV (modelo, prévia, relatório de erros)
- [x] App instalável no celular (PWA) e link de assinatura da agenda para Google Agenda/iPhone (ICS)
- [x] Verificação em duas etapas (2FA) com códigos de recuperação
- [x] Troca de senha obrigatória no primeiro acesso e após senha provisória
- [x] Botão de WhatsApp por link (wa.me) com modelos editáveis; o envio automático pela API oficial continua na fase 2
- [x] Modo WhatsApp Web (aba fixa na recepção) e tela "Lembretes de amanhã" (um por vez, marca enviado e confirmado)

### Pacotes, recorrência e pagamento de profissionais (v0.3) — entregue

- [x] Cadastro de produtos e serviços com tipo (consulta, avaliação, sessão, exame, produto)
- [x] Catálogo de pacotes de sessões; pacote/autorização por paciente com saldo (liberadas, usadas, agendadas, livres) e validade
- [x] Agendamento recorrente (semanal, quinzenal, mensal; vários dias da semana; pular datas ocupadas; cancelar a série)
- [x] Remuneração do profissional (por hora, por atendimento, %), horas fora da agenda, fechamento com aprovação do proprietário
- [x] Contas a pagar e a receber e fluxo de caixa com provisões da agenda

### Onda 1: dinheiro e faltas (v0.4) — entregue

- [x] Confirmação por link: o lembrete do WhatsApp leva um link; o paciente confirma ou pede remarcação com um toque, sem API paga
- [x] Caixa da recepção: recebimento no check-out, recibo numerado, parcelas de pacote, estorno e fechamento do caixa do dia
- [x] Relatório mensal para o Receita Saúde e para a NFS-e do contador (planilha)
- [x] Fila de renovação de pacotes, autorizações e carteirinhas de convênio
- [x] Painel do dono: dinheiro do mês, faltas, ocupação das salas, mapa de horários ociosos e pendências

Pendências:
- [ ] Tela "Meus atendimentos e repasses" para o próprio profissional consultar suas horas
- [ ] Faturamento das guias de convênio a partir das autorizações
- [ ] Tornar o 2FA obrigatório por perfil (ex.: Proprietário, Administrador, Financeiro) via cliente.json
- [ ] Redefinição de senha por e-mail
- [ ] Sincronização nos dois sentidos com o Google Agenda (hoje o celular só lê a agenda)
- [ ] Importadores prontos para sistemas específicos, conforme o que cada cliente usa

### Oportunidades (v0.5) — entregue

- [x] Tela Oportunidades: horários liberados por cancelamento × lista de espera, avaliações que não viraram tratamento, pacientes para chamar de volta, aniversariantes
- [x] Lista de espera por profissional, dias e turnos (inclusão pela ficha)
- [x] Pesquisa de satisfação por link (NPS geral e por profissional, comentários) com convite para avaliar no Google
- [x] "Como conheceu a clínica" no cadastro e relatório de origem × conversão × receita
- [x] Código NBS no cadastro de serviços e na planilha mensal (reforma tributária)

### Operação diária (v0.6) — entregue

Guia: [OPERACAO-DIARIA.md](OPERACAO-DIARIA.md)

- [x] Sugestão de horários cruzando profissional, sala, jornada, bloqueios e duração por convênio
- [x] Encaixe com autorização e destaque; bloqueios editáveis por profissional, secretária e administração
- [x] Confirmação com origem; indicadores de comparecimento e faltas recorrentes
- [x] Aviso de chegada que só some ao iniciar o atendimento, com som por profissional
- [x] Tabela de preços e regras contratuais por convênio (base da conciliação e da antiglosa)
- [x] Saldo de pacotes em verde, amarelo e vermelho
- [x] Agentes de gestão: dez conferências diárias de financeiro, convênios, agenda, satisfação, cadastro e segurança ([AGENTES.md](AGENTES.md))

## Plano 2027

Detalhes, oportunidades de negócio e preços sugeridos: aba "Plano 2027" do plano executável. Cada trimestre é testado no Instituto antes de ir para os outros clientes.

| Trimestre | Tema | Entregas |
|---|---|---|
| T1 (jan-mar) | Obrigações e rotina | NFS-e nacional integrada com IBS/CBS e NBS · cobrança por PIX com QR no recibo (sem débito automático) · horários e bloqueios · área do profissional · documentos com aceite · 2FA obrigatório e senha por e-mail · painel do implantador e configuração guiada (2º cliente) |
| T2 (abr-jun) | Diferencial auditivo | Audiograma digital e laudo · jornada do aparelho auditivo (teste, venda, retornos, garantia, troca) · estoque de pilhas e acessórios · agendamento online com pré-cadastro · teleatendimento (link de vídeo na agenda) |
| T3 (jul-set) | Convênios e clínico | Guias e autorizações · lote TISS · conciliação e glosas · prontuário com evolução por voz (IA, com consentimento) · audiometria ocupacional e triagem escolar (B2B) · contrarreferência ao médico que indicou |
| T4 (out-dez) | Escala | WhatsApp oficial opcional (lembrete automático) · assistente do dono por WhatsApp · decisão multi-clínica (uma instalação para vários clientes) · contrato de operador de dados (LGPD) · preparação do split payment (obrigatório em 2028) |

## Fase 2 · Clínico e lembretes (v0.2) — 6 a 8 semanas

- Prontuário: anamnese, diagnóstico (CID), evolução por sessão (modelos separados para fono e psicologia), plano terapêutico, encaminhamentos, medicações
- Evolução assinada vira imutável (correção por adendo); sigilo da psicologia: só o psicólogo responsável lê
- Exames: audiometria, PEATE/BERA, processamento auditivo, avaliações neuropsicológicas, laudos externos; arquivo + resultado estruturado + validade + gráfico evolutivo
- [x] WhatsApp oficial (Meta): confirmação 48 h, 24 h e no dia, por botão, e aviso de chegada ao profissional. Vem desligado ([WHATSAPP-AUTOMATICO.md](WHATSAPP-AUTOMATICO.md))
- [x] Secretária virtual: marca, remarca, confirma e inclui na lista de espera; funciona sem IA paga. Vem desligada ([SECRETARIA-VIRTUAL.md](SECRETARIA-VIRTUAL.md))
- WhatsApp oficial: aviso de falta
- Alertas clínicos: paciente sem retorno, plano terapêutico vencido

Pré-requisito em paralelo: número de WhatsApp verificado na Meta e modelos de mensagem aprovados.

## Fase 3 · Convênios e glosas (v0.3) — 8 a 10 semanas

- Guias de autorização com status (solicitada, em aprovação, aprovada, vencida, utilizada) e sessões autorizadas x usadas
- Geração de lotes XML no padrão TISS da ANS
- Fechamento: produção realizada x faturada x recebida, item a item, com alerta de diferenças
- Glosas: tipo, motivo, prazo de recurso, documentos necessários, recurso gerado
- Motor antiglosa: checagem antes do envio (assinatura, guia completa, datas, autorização vencida, documentos)

## Fase 4 · Financeiro e aparelhos auditivos (v0.4) — 8 a 10 semanas

- Contas a receber e a pagar, categorias, fluxo de caixa diário a anual, receita, despesa, lucro e margem
- Conciliação com extrato bancário (OFX/Open Finance) e PIX de cobrança
- **Aprovações**: pagamento sugerido só é autorizado pelo proprietário (dupla validação opcional); o sistema nunca paga
- Aparelhos: fabricantes, fornecedores, modelos, lotes, número de série, estoque mínimo e crítico, reservas
- Calculadora de preço (custo, impostos, comissão, frete, margem)
- Pós-venda: adaptação, revisões, garantia, assistência técnica
- Contratos de venda, termo de garantia e de recebimento com assinatura eletrônica

## Fase 5 · Omnichannel e IA (v0.5) — 8 a 12 semanas

- Central única: WhatsApp, Instagram Direct e comentários, Messenger, registro de ligações, check-in; tudo ligado à ficha pelo contato (a busca por contato da fase 1 é a base)
- IA de ocupação: detecta cancelamento, encontra pacientes compatíveis e oferece o horário
- Assistente do proprietário via WhatsApp: perguntas ("faturamento do mês?", "quem faltou hoje?") respondidas com dados do sistema; aprovações só por link com confirmação em 2FA
- Pesquisa de satisfação e NPS, pedido de avaliação no Google
- Portal de notícias (fono, psicologia, saúde, legislação, convênios)

## Evoluções do modelo replicável

- [ ] Imagens prontas publicadas no GitHub Container Registry (instalação sem compilar no servidor)
- [ ] Painel do implantador: lista de clientes, versão de cada um, último backup, saúde
- [ ] Logo do cliente na tela de login e documentos
- [ ] Textos de contrato e termos por cliente em `clientes/<slug>/modelos/`
- [ ] Monitoramento externo (uptime) e alerta de backup não realizado

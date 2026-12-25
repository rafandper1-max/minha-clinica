# Pacotes, agendamento recorrente e financeiro

## Produtos e serviços

**Configurações → Produtos e serviços.** Cada item tem tipo (consulta, avaliação, sessão, exame, produto ou outro), especialidade, duração e preço. Produtos não aparecem na agenda. Mudar o preço vale para os próximos agendamentos.

## Pacotes de sessões e autorizações de convênio

1. **Configurações → Pacotes**: cadastre os pacotes que a clínica vende (ex.: "Fonoterapia: 10 sessões", R$ 1.500,00, validade de 90 dias).
2. Na **ficha do paciente → Pacotes e autorizações → Abrir pacote / autorização**:
   - **Particular**: escolha o pacote do catálogo (ou personalize), número de parcelas e 1º vencimento. As parcelas entram em *Contas a receber*.
   - **Convênio**: informe o convênio, nº da guia/senha e quantas sessões foram autorizadas.
   - **Cortesia**: sessões sem custo.
3. A ficha mostra **liberadas, usadas, agendadas e saldo livre**. Regras do saldo:
   - realizada consome uma sessão; agendada/confirmada reserva uma;
   - falta consome (se marcado "falta não reposta consome sessão"), a não ser que seja reposta por encaixe;
   - cancelada e reagendada devolvem a sessão.
4. **Ajustar** aumenta as sessões (ex.: o convênio autorizou mais) ou muda a validade. **Cancelar** só é possível sem sessões agendadas; parcelas ainda não recebidas são canceladas.

O sistema **não deixa agendar** além do saldo, com serviço diferente do pacote ou depois da validade.

## Agendamento recorrente

No **Novo agendamento**, escolha o pacote do paciente (opcional) e, em *Agendamento recorrente*: repetir toda semana, a cada 2 ou 4 semanas, os dias da semana (ex.: segunda e quarta), o número de sessões e/ou a data limite. A lista de datas aparece antes de confirmar.

Se algum horário estiver ocupado: *não agendar nada e me avisar* (padrão) ou *pular as datas ocupadas* (as puladas aparecem na mensagem). Para encerrar uma série, abra uma sessão e use **Cancelar esta e as próximas da série**.

## Pagamento de profissionais

1. **Configurações → Profissionais → Editar → Como é pago**: por hora (valor da hora), por atendimento, % do valor do atendimento ou sem repasse. Defina também se falta do paciente é paga e a chave PIX.
2. Na agenda, marque os atendimentos como **realizados** (botões de jornada). Só realizados (e faltas, se for o caso) entram.
3. **Financeiro → Pagamento de profissionais**:
   - *Apurado e ainda não fechado*: horas, atendimentos e valor de cada profissional. É a **provisão** que já aparece no fluxo de caixa.
   - *Horas fora da agenda*: reuniões, supervisão, plantão (só para quem recebe por hora).
   - **Fechar período**: congela o valor, permite ajuste (+ bônus, − adiantamento) e lança a **saída prevista** em Contas a pagar.
   - **Aprovar**: só o **proprietário**. Sem aprovação, ninguém consegue registrar o pagamento.
   - **Registrar pagamento**: depois de aprovado, o financeiro informa a data e a forma; a saída vira realizada.
   - O nome do profissional abre o **demonstrativo** (atendimentos, horas, aprovação, pagamento), que pode ser impresso ou salvo em PDF.

Por hora, conta a **duração agendada** do atendimento (ex.: sessão de 45 min = 0,75 h).

## Contas a pagar e a receber e fluxo de caixa

- **Contas a pagar e receber**: lançamentos por mês, com filtro; *Novo lançamento* aceita repetição mensal (aluguel, internet). *Receber/Pagar* registra a data e a forma.
- **Fluxo de caixa**: por mês, entradas e saídas realizadas e previstas, saldo do mês e acumulado. Com *incluir previsões da agenda*: receita estimada de atendimentos particulares avulsos agendados e custo previsto dos profissionais (apurado não fechado + agenda futura).

Quem vê: só Proprietário e Administrador (pode haver mais de um usuário com perfil Proprietário, como um sócio que é administrador geral: ele vê e aprova tudo, inclusive prontuários; só um proprietário pode dar esse perfil, em Configurações > Usuários) (informações sensíveis: fluxo, contas, pagamento de profissionais, Receita Saúde, painel e impacto financeiro das faltas). Secretária e perfil Financeiro operam o Caixa do dia e os pacotes, sem ver o restante. O menu junta tudo em **Financeiro** (abas: Caixa do dia, Fluxo de caixa, Contas, Pagamento de profissionais, Receita Saúde); para a secretária aparece só "Caixa". Agenda, Lembretes, Faltas, Renovações e Oportunidades ficam como abas dentro de **Agenda**. Tudo fica na Auditoria.

## Receita Saúde e notas fiscais

Em **Financeiro → Receita Saúde e notas** fica, mês a mês e por profissional, tudo o que os pacientes pagaram: data, nº do recibo, quem pagou e o CPF, paciente e CPF, valor e forma. O botão **Baixar planilha (Excel)** gera o arquivo para o contador.

- Profissional que atende como autônomo (pessoa física): lança cada pagamento no app **Receita Saúde** da Receita Federal (obrigatório desde 2025).
- Clínica que recebe como empresa (CNPJ): o contador emite a nota fiscal de serviço (NFS-e) a partir da planilha.

Recebimentos sem CPF de quem pagou aparecem em destaque: complete o cadastro do paciente ou do responsável.

## Painel do dono

**Painel** (Proprietário, Administrador, Financeiro e Auditoria) mostra o mês: recebido e a receber, pago e a pagar, resultado do caixa, taxa de faltas e o valor das faltas sem compensação. Mostra também a ocupação das salas na semana, as horas de cada profissional, um mapa de horários ociosos e uma lista do que precisa de decisão (pagamentos esperando aprovação, atendimentos sem recebimento, contas vencidas, pacotes para renovar, pedidos de remarcação). O botão **Mandar resumo no WhatsApp** abre o WhatsApp com o resumo pronto para enviar a quem você escolher.

## Convênios

Conferência antes do faturamento, lotes, recebimentos, glosas e relatórios: ver [CONVENIOS.md](CONVENIOS.md).

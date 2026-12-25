# Operação diária

Guia da agenda, dos bloqueios, da chegada do paciente e da tabela de preços por convênio.

## Agendar com sugestão de horário

1. Em **Agenda**, clique em **+ Agendar**, escolha o paciente, o serviço e, se quiser, o profissional.
2. Clique em **Sugerir horários**. O sistema cruza a jornada do profissional, os atendimentos, as salas, os bloqueios e a duração do serviço naquele convênio, e mostra só horários em que tudo está livre, com preferência pelos que não deixam buraco na agenda.
3. Clique em uma sugestão para preencher data, hora, sala e profissional. A linha verde confirma a duração e o valor. A conferência é refeita na hora de gravar.

A sugestão usa a sala em que o profissional mais atende. Para restringir (por exemplo, audiometria só na cabine), marque as **salas indicadas** em Configurações → Produtos e serviços.

**Paciente novo:** digite o nome e clique em **Cadastrar**. O sistema procura ficha com o mesmo CPF, telefone ou nome antes de criar a ficha, que fica marcada como *cadastro incompleto* até alguém salvar a ficha completa.

## Encaixe

Horário ocupado ou bloqueado só aceita agendamento como **encaixe**. Ele aparece com contorno tracejado laranja e etiqueta, e guarda quem autorizou e o motivo.

| Quem marca | Quem autoriza |
|---|---|
| Proprietário e Administrador | A própria pessoa |
| Profissional, na própria agenda | A própria pessoa |
| Secretária | Escolhe no formulário quem autorizou |

## Bloqueios e jornada

Em **Agenda → Bloqueios e horários**, ou no botão **Bloquear** da agenda: almoço, férias, reunião, feriado ou manutenção. O bloqueio pode ser de um profissional, de uma sala ou da clínica inteira, de algumas horas ou do dia todo, e pode repetir toda semana. Secretária, administrador e proprietário editam todos; o profissional edita só os seus. O sistema registra quem criou, alterou e removeu.

Na mesma tela fica a **jornada** de cada profissional. Sem jornada cadastrada, vale o horário de funcionamento da clínica. Feriados não são preenchidos sozinhos: cadastre um bloqueio da clínica inteira.

## Confirmação e faltas

- Cada confirmação guarda data, hora, usuário e origem (link do paciente, secretária, profissional e, no futuro, WhatsApp automático e IA). Ao mudar o horário, o atendimento volta para *Agendado* e precisa de nova confirmação.
- **Agenda → Faltas** mostra comparecimento, ausência e cancelamento, no total e por profissional, as faltas recorrentes e os atendimentos passados sem registro.
- A falta automática (depois de X horas sem registro) vem **desligada**. O limite de faltas recorrentes e a falta automática ficam em Configurações → Agenda e alertas.

## Chegada do paciente

Quando a recepção clica em **Chegou**, o profissional vê o aviso **Paciente aguardando** em qualquer tela em que esteja. O aviso só some quando o atendimento é iniciado (ou se o atendimento for cancelado ou marcado como falta). O som é ligado ou desligado por cada profissional no próprio aviso ou em Minha conta. O navegador só toca som depois do primeiro clique na página.

O botão **Avisar profissional** abre o WhatsApp com a mensagem pronta, usando o telefone em Configurações → Profissionais.

## Tabela de preços e regras do convênio

Em **Configurações → Tabela de preços**, cada convênio tem preço, duração, código, exigência de autorização e máximo de sessões por serviço. O campo **Reajuste (%)** corrige todos de uma vez antes de salvar. As regras do contrato (vigência, prazos e exigências) ficam em **Convênios**.

- Particular usa o preço e a duração do próprio serviço.
- Serviço sem preço no convênio usa o valor particular, com aviso no agendamento.
- Atendimentos já marcados mantêm o valor original.

## Saldo de pacotes

Verde: há saldo. Amarelo: restam poucas sessões (padrão: 2). Vermelho: acabou (padrão: 0). Os limites ficam em Configurações → Agenda e alertas.

## Para quem desenvolve

| Precisa de | Use |
|---|---|
| Horários livres | `findFreeSlots` (`src/lib/free-slots.ts`) |
| Preço, duração e regras | `loadTerms` / `resolveTerms` (`src/lib/pricing.ts`) |
| Confirmar um atendimento | `confirmAppointment` (`src/lib/attendance.ts`), sempre com a origem |
| Paciente sem duplicar | `findDuplicatePatients`, `createBasicPatient` (`src/lib/patient-registration.ts`) |
| Marcar | `createAppointments` (`src/lib/scheduling.ts`), que confere conflito dentro da transação |

O banco também recusa dois atendimentos no mesmo profissional ou sala, exceto encaixes, que exigem o nome de quem autorizou.

# Secretária virtual

Responde aos pacientes no WhatsApp da clínica e mexe na agenda real. Vem **desligada**. Funciona sem conta paga de IA: a conversa segue por opções numeradas e o que não ficar claro vai para a recepção.

## O que ela faz sozinha

- **Marca** um horário novo, só nos serviços e convênios escolhidos em Configurações › Secretária virtual. Se o paciente tem pacote com saldo, a sessão sai dele, com o profissional que já o acompanha.
- **Remarca** com o mesmo profissional. O horário antigo vale até o paciente escolher e confirmar outro.
- **Confirma** a presença, **informa** os horários marcados para aquele número e, se não há vaga, **inclui na lista de espera**.
- **Cadastra** quem é novo com nome, nascimento e responsável (se menor). A ficha fica marcada como incompleta para a recepção terminar.

Antes de marcar ou remarcar ela sempre repete o horário e espera um "sim". O horário é conferido de novo na hora de gravar, com as mesmas travas das telas: sala, profissional, paciente, bloqueios e saldo do pacote.

## O que sempre vai para a recepção

Cancelamento, dúvida (preço, convênio, exame, documento, sintoma), áudio, foto ou arquivo, pedido para falar com uma pessoa, convênio fora da lista, remarcação em cima da hora, paciente que parece já ter ficha com outro telefone e mensagem não entendida duas vezes seguidas.

A mensagem aparece em **Agenda › Mensagens automáticas** com o motivo e os dados já informados. Enquanto ela não for tratada, a secretária virtual não responde àquele número (por até 24 horas).

**Risco à vida ou violência:** ela responde com os telefones 192, 190 e 188 e põe a mensagem no topo da fila com destaque. A identificação é por palavras, então pode falhar: a equipe continua responsável por ler as mensagens.

Ela não dá orientação clínica e não cancela consultas. Os textos são fixos; a IA nunca escreve ao paciente.

## Testar

O **simulador** fica em Configurações › Secretária virtual e funciona com ela desligada. Usa a agenda real e não grava nem envia nada. Informe o WhatsApp de um paciente para simular a conversa dele.

## Ligar

1. Ligue as mensagens automáticas ([WHATSAPP-AUTOMATICO.md](WHATSAPP-AUTOMATICO.md)): ela usa o mesmo número da Meta e precisa do sistema publicado em HTTPS.
2. Escolha os serviços, os convênios sem autorização prévia, a antecedência mínima e até quantos dias procurar.
3. Confira em Agenda › Bloqueios e horários a jornada de cada profissional e bloqueie os feriados estaduais e municipais. Ela já pula os nacionais, o Carnaval e Corpus Christi, e oferece todo o resto que estiver livre.
4. Teste no simulador e escolha "Ligada".

## Claude (opcional, pago por uso)

Com `ANTHROPIC_API_KEY` no servidor e a opção marcada, o Claude classifica as frases que as regras não entendem ("consegue me encaixar mais pro fim da tarde?"). Ele só devolve a intenção, a opção e o dia ou período. Não vê a agenda, não escreve ao paciente e não executa nada. O texto vai sem telefone, CPF e e-mail; nomes e datas de nascimento pedidos no cadastro não são enviados, mas o paciente pode escrever um nome por conta própria. Se a chamada falhar, a conversa segue pelas regras.

Antes de usar, inclua a Anthropic na política de privacidade da clínica como operadora de dados.

## Limites

- Até 2 marcações e 60 respostas por número por dia.
- Conversa parada por 2 horas recomeça do zero.
- As respostas dela ficam guardadas por 90 dias.
- Números de profissionais cadastrados não recebem resposta automática.

## Código

`src/lib/assistant/`: `policy.ts` (leitura das mensagens), `engine.ts` (conversa, sem banco), `service.ts` (agenda, sessão e simulador), `interpreter.ts` (Claude). A entrada é `src/lib/messaging/inbound.ts`.

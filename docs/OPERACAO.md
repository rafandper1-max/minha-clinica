# Operação do dia a dia

Todos os comandos rodam na pasta do projeto, no servidor do cliente.

| Tarefa | Comando |
| --- | --- |
| Ver se está no ar | `docker compose --env-file clientes/<slug>/.env ps` |
| Ver registros (logs) | `docker compose --env-file clientes/<slug>/.env logs -f app` |
| Backup agora | `./scripts/backup-agora.sh <slug>` |
| Restaurar backup | `./scripts/restaurar.sh <slug> clientes/<slug>/backups/<arquivo>.dump` |
| Atualizar versão | `./scripts/atualizar.sh <slug> [v0.2.0]` (faz backup antes) |
| Parar / iniciar | `docker compose --env-file clientes/<slug>/.env stop` / `start` |

## Backups

- Automático todo dia às 02h (configurável em `BACKUP_HORA`), guardando 30 dias (`BACKUP_DIAS`), em `clientes/<slug>/backups/`.
- **Cópia externa é obrigatória**: um backup que só existe no mesmo servidor some junto com ele. Use `rclone` para enviar a pasta a um armazenamento em nuvem no Brasil, agendado no `cron`:
  ```bash
  # crontab -e
  30 3 * * * rclone sync /caminho/minha-clinica/clientes/<slug>/backups remoto:minha-clinica-<slug>
  ```
- **Teste a restauração uma vez por mês** em um servidor de teste.

## Atualizações

1. As mudanças são testadas e marcadas com uma versão (tag `vX.Y.Z`) no GitHub.
2. Em cada cliente: `./scripts/atualizar.sh <slug> vX.Y.Z`. O script faz backup, troca o código, reconstrói e aplica as migrações.
3. Atualize primeiro um cliente piloto; espere um dia; depois os demais.

## Usuários

- Crie e desative usuários em **Configurações**. Nunca apague: desative, para manter a auditoria.
- Senha esquecida: o administrador desativa e cria um novo usuário, ou o proprietário redefine (recurso de redefinição por e-mail está no roteiro).

## Incidente de segurança

1. Desative usuários suspeitos.
2. Consulte **Auditoria** para ver quem acessou o quê.
3. Troque `SESSION_SECRET` no `.env` e reinicie (`docker compose ... up -d`): todos precisam entrar de novo. Atenção: quem usa verificação em duas etapas precisa ativá-la de novo (o segredo é cifrado com essa chave); antes, desligue o 2FA dessas pessoas em Configurações > Usuários.
4. A clínica, como controladora, avalia a comunicação à ANPD e aos pacientes (LGPD, art. 48).

## Segurança dos usuários

- **Senha esquecida**: Configurações > Usuários > Nova senha gera uma senha provisória; a pessoa troca no primeiro acesso.
- **Celular perdido (2FA)**: a pessoa entra com um código de recuperação, ou o administrador usa Configurações > Usuários > Desligar 2FA.
- **Link da agenda vazado**: a pessoa gera um link novo em Agenda no celular (o antigo para de funcionar). Ao desativar um usuário, o link dele também para.

## Lembretes pelo WhatsApp (rotina da recepção)

1. Em **Configurações → Mensagens WhatsApp**, escolha **WhatsApp Web** (uma vez só).
2. No computador da recepção, abra https://web.whatsapp.com e entre com o número da clínica.
3. Todo fim de tarde, abra **Lembretes** no menu. O sistema mostra os atendimentos do próximo dia de atendimento (na sexta, mostra sábado ou segunda, conforme a agenda da clínica).
4. Clique em **Enviar um por um**. Para cada paciente: confira o texto, clique em **Abrir no WhatsApp Web e ir para o próximo**, clique em enviar na aba do WhatsApp e volte.
5. A mensagem leva um **link de confirmação**. O paciente toca em "Confirmo minha presença" ou "Preciso remarcar" e a resposta aparece sozinha em **Lembretes** e na tela **Hoje** (atualize a página). Quem pedir para remarcar aparece em destaque na tela Hoje até alguém clicar em **Resolvido**.
6. Se o paciente responder por mensagem em vez de usar o link, clique em **Confirmou** na linha dele.

O link só funciona para aquele atendimento, até o horário marcado, e mostra só o primeiro nome, o dia, a hora e o profissional. Abrir o link não muda nada: só o toque no botão registra a resposta.

Nada é enviado sozinho: quem envia é sempre a pessoa. Cada lembrete marcado fica registrado na Auditoria.

## Caixa da recepção (check-out)

1. Quando o paciente particular termina o atendimento, clique em **Receber** na tela Hoje (ou abra **Caixa**).
2. Confira valor, forma de pagamento, quem pagou e o CPF de quem pagou (o sistema sugere o responsável financeiro, depois o legal, depois o paciente).
3. Clique em **Confirmar recebimento** e em **Imprimir recibo** (sai em PDF ou papel, com número sequencial).
4. Parcelas de pacote vencidas de quem veio no dia aparecem no próprio caixa.
5. No fim do dia, conte o dinheiro da gaveta e clique em **Fechar o caixa**. Depois de fechado, só o financeiro reabre. Estornos ficam na Auditoria.

Sessões de pacote e de convênio não são cobradas no caixa. O sistema só **registra** recebimentos: nada é cobrado nem pago sozinho.

## Renovação de pacotes

Abra **Lembretes → Renovações de pacotes** (ou o aviso na tela Hoje). Aparecem pacotes e autorizações com 2 sessões ou menos, esgotados há até 45 dias, vencendo em até 15 dias ou vencidos há até 30 dias com saldo, e carteirinhas de convênio vencendo em até 30 dias. Mande a mensagem "Pacote terminando" pelo WhatsApp e clique em **Marcar avisado**. Quando um pacote novo do mesmo serviço é aberto, o antigo sai da fila.

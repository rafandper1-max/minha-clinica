# Mensagens automáticas de WhatsApp

O sistema confirma consultas (48h antes, 24h antes e no dia), entende a resposta do paciente e avisa o profissional quando ele chega. Usa a API oficial da Meta, direto, sem intermediário. Vem **desligado**.

## O que sai e quando

| Aviso | Para quem | Quando |
| --- | --- | --- |
| 48h antes | Paciente que ainda não respondeu | 48h antes do horário |
| 24h antes | Quem não respondeu recebe novo pedido; quem confirmou recebe só o lembrete | 24h antes do horário |
| No dia | Paciente que ainda não respondeu | Na abertura da janela de envio, até 30 min antes do horário |
| Chegada | Profissional com WhatsApp cadastrado | Até cerca de 1 min depois da recepção registrar a chegada |

- Os avisos a pacientes só saem dentro da janela configurada (padrão 7h30 às 20h). O que cairia mais tarde é adiantado.
- Quem marca a consulta depois da hora de uma etapa não recebe aquela etapa.
- Se a recepção já marcou o lembrete como enviado na tela Lembretes, o de 24h não sai.
- O mesmo aviso nunca sai duas vezes. Se a Meta não responder, o envio fica como "Falhou, envio incerto" e não se repete sozinho.
- O texto não cita o serviço nem a especialidade, porque a mensagem aparece na tela bloqueada do celular.

## Respostas do paciente

- Botão **Confirmar** ou texto claro ("sim", "confirmo"): o atendimento passa a Confirmado.
- Botão **Preciso remarcar** ou pedido claro: aparece como pedido de remarcação na tela Hoje.
- **SAIR**: desliga os avisos automáticos daquele número.
- Cancelamentos, dúvidas e áudios ficam em **Agenda › Mensagens automáticas** para a recepção. O sistema nunca cancela sozinho.

## Ligar

Faça primeiro o passo 1 em **modo teste** (Configurações › Mensagens WhatsApp): a tela mostra o que sairia, sem enviar nada.

1. Escolha "Teste" e confira os avisos por um ou dois dias.
2. No Gerenciador do WhatsApp da Meta, cadastre os três modelos mostrados em Configurações › "Modelos para aprovar na Meta" (categoria Utilidade, português BR, botões de resposta rápida) e espere a aprovação.
3. No painel de desenvolvedor da Meta, crie um usuário do sistema com token permanente e as permissões `whatsapp_business_messaging` e `whatsapp_business_management`.
4. Preencha no servidor (Vercel: variáveis do projeto; Docker: `clientes/<slug>/.env`) e reinicie:

| Variável | O que é |
| --- | --- |
| `WHATSAPP_TOKEN` | Token permanente do usuário do sistema |
| `WHATSAPP_PHONE_ID` | ID do número de telefone (não é o número) |
| `WHATSAPP_APP_SECRET` | Chave secreta do aplicativo |
| `WHATSAPP_VERIFY_TOKEN` | Senha inventada por você, usada no passo 5 |
| `CRON_SECRET` | Senha da tarefa que roda a cada minuto. No Docker, se ficar vazia, usa `SESSION_SECRET` |
| `WHATSAPP_API_VERSION` | Opcional; padrão `v26.0` |

5. Na Meta, cadastre o webhook `https://SEU-DOMINIO/api/whatsapp/webhook` com o mesmo `WHATSAPP_VERIFY_TOKEN` e assine o campo `messages`.
6. Volte às Configurações e escolha "Ligado".

Nunca envie esses segredos por conversa ou e-mail, nem os coloque no repositório.

## Limites

- **No notebook** (sem endereço público) os avisos podem sair, mas as respostas não chegam, porque a Meta precisa alcançar o sistema por HTTPS. Para uso real, publique antes (`docs/PUBLICACAO.md`).
- Um número tem um só webhook por aplicativo da Meta. Se outro sistema já recebe as mensagens desse número, combine antes de trocar.
- A resposta livre da recepção só é aceita até 24h depois da última mensagem do paciente (regra da Meta).
- Na Vercel, o cron de 1 em 1 minuto exige o plano Pro.

## Código

`src/lib/messaging/`: `policy.ts` (regras e textos), `dispatcher.ts` (fila), `inbound.ts` (respostas), `cloud-api.ts` (Meta). Rotas: `/api/tarefas/mensagens` e `/api/whatsapp/webhook`.

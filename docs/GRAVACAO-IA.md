# Gravação da sessão com IA

O profissional grava a sessão no navegador. O sistema transcreve, prepara um rascunho no prontuário e apaga a transcrição quando o profissional assina. Vale para fonoaudiologia e psicologia. Vem **desligado**.

## Regras

- Só grava com o **termo do paciente** registrado na ficha, para a área do profissional. Fono e psicologia são autorizadas à parte. Menor de 18 anos: assina o responsável legal.
- O paciente pode recusar ou revogar. Ao revogar, a gravação para e as transcrições ainda guardadas são apagadas na hora.
- O **áudio nunca é guardado**. Ele fica na memória do navegador até ser enviado, e o servidor o descarta depois de transcrever.
- A **transcrição** fica no banco até a assinatura ou por no máximo 7 dias. Só o autor lê.
- A IA não assina, não cria diagnóstico e lista o que ficou incerto em "Conferir antes de assinar". O sistema recusa a assinatura enquanto esse bloco estiver no texto.
- O registro leva a marca "redigido com IA e revisado".
- Antes de o texto ir para a Anthropic, saem os nomes cadastrados (paciente, responsáveis e profissional), e-mails e números longos. **Outros nomes e fatos ditos na sessão podem permanecer**: o texto não fica anônimo.
- Há um limite de minutos por mês. Ao atingir, novas gravações não começam; a que está em curso termina.

## Uso

1. Na ficha do paciente, em "Termo de gravação das sessões", imprima o termo, colha a assinatura e registre a decisão.
2. No dia do atendimento, o profissional abre o prontuário e toca em **Começar a gravar**.
3. No fim, **Encerrar e gerar rascunho**. O rascunho abre para revisão, com a transcrição ao lado.

Mantenha a tela do prontuário aberta durante a sessão. Se a internet cair, os trechos esperam no aparelho. Se a aba fechar, perde-se no máximo o trecho atual (até 3 minutos, mais os que ainda não foram enviados).

## Ligar

Comece pelo **modo teste** (Configurações › Gravação com IA), com um paciente fictício: o áudio é descartado e o rascunho é um exemplo que não pode ser assinado.

1. Peça ao advogado para revisar o termo e cole o texto final nas Configurações.
2. Na AWS, crie um usuário só para isto, com permissão apenas para `transcribe:TranscribeAudio`, e um alerta de orçamento.
3. No Console da Anthropic, crie uma chave só para isto e defina o limite de gasto. O modelo usado (Claude Opus 5.6) exige retenção de 30 dias no fornecedor.
4. Preencha no servidor e reinicie:

| Variável | O que é |
| --- | --- |
| `TRANSCRICAO_AWS_KEY_ID` | Chave de acesso do usuário da AWS |
| `TRANSCRICAO_AWS_SECRET` | Segredo dessa chave |
| `TRANSCRICAO_AWS_REGION` | Opcional; padrão `sa-east-1` (São Paulo) |
| `ANTHROPIC_API_KEY` | Chave da Anthropic |

5. Marque que o termo foi revisado, defina o limite de minutos e escolha "Ligado".

O navegador só libera o microfone em endereço `https://` ou em `localhost`. Nunca envie as chaves por conversa ou e-mail.

## Código

`src/lib/recording/`: `policy.ts` (regras e termo), `providers.ts` (Amazon e Anthropic), `service.ts` (fluxo), `settings.ts`. Rotas em `/api/gravacoes`. Gravador em `pacientes/[id]/prontuario/recorder.tsx`. O prazo de 7 dias é aplicado por `/api/tarefas/mensagens` e ao abrir um prontuário.

-- O modelo "lembrete" original dizia "amanhã", o que fica errado quando a mensagem da sexta é
-- para o atendimento de segunda. Só troca o texto se a clínica ainda não editou o modelo.
UPDATE "MessageTemplate"
SET "body" = 'Olá, {primeiro_nome}! Passando para lembrar do seu atendimento de {dia_semana}, {data}, às {hora}, com {profissional} ({servico}). Se precisar remarcar, é só responder esta mensagem. {clinica}',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'lembrete'
  AND "body" = 'Olá, {primeiro_nome}! Passando para lembrar do seu atendimento amanhã, {dia_semana}, {data}, às {hora}, com {profissional} ({servico}). Se precisar remarcar, é só responder esta mensagem. {clinica}';

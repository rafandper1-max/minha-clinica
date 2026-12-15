# Importar dados de outro sistema (Excel ou CSV)

Menu **Pacientes > Importar planilha** (ou **Configurações > Importar dados**). Disponível para Proprietário e Administrador.

1. **Baixe o modelo** (.xlsx). Ele já vem com as listas de profissionais, serviços, salas e convênios cadastrados, então cadastre-os em Configurações antes.
2. Preencha:
   - **Pacientes**: um por linha. Só o nome é obrigatório. CPF e "Código no sistema anterior" evitam duplicar.
   - **Atendimentos**: histórico (datas passadas) e agenda futura (datas futuras) na mesma aba. Paciente, data, hora, profissional e serviço são obrigatórios.
3. **Envie e analise**. O sistema mostra quantos pacientes e atendimentos entram, a prévia e cada linha com erro e o motivo. Nada é gravado nesta etapa.
4. **Importe**. Só as linhas válidas são gravadas. Baixe o relatório de erros, corrija a planilha e envie de novo: o que já foi importado não é duplicado.

## Dicas para planilhas exportadas de outros sistemas
- Os títulos de coluna aceitam variações comuns (ex.: "Paciente", "Nome do paciente"; "Status" para Situação; "Procedimento" para Serviço). Se uma coluna não for reconhecida, renomeie o título para o do modelo.
- Datas: dd/mm/aaaa ou data do Excel. Horas: 14:00, 14h, 14h30.
- Situação aceita: Agendado, Confirmado, Realizado/Atendido, Faltou/Não compareceu, Cancelado/Desmarcado. Vazia = Realizado (passado) ou Agendado (futuro).
- Sem sala na planilha, o sistema escolhe uma sala livre no horário.
- Arquivos .xls antigos: abra no Excel e salve como .xlsx. CSV pode ser separado por ; ou ,.
- Tudo fica registrado na Auditoria (quem importou, quando e quantos registros).

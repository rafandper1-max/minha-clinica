# Dados fictícios para demonstração e treinamento

O script `prisma/demo-data.ts` cria uma clínica "de mentira" para apresentar o sistema ou treinar a equipe:

- 30 pacientes fictícios (16 adultos e 14 crianças com responsável), alguns com convênio, alguns sem WhatsApp e alguns com alerta na ficha;
- telefones que não existem de verdade, no formato (16) 90000-0NNN, para que nenhuma mensagem chegue a um desconhecido; os pacientes fictícios ficam sem CPF, porque qualquer CPF válido pode pertencer a alguém;
- 5 profissionais fictícios (fono, audiologia e psicologia) e 2 convênios fictícios;
- 5 semanas de agenda (as 2 semanas anteriores, a atual e as 2 seguintes; num domingo, a "atual" já terminou) com sessões semanais fixas, avaliações e exames avulsos;
- **financeiro de janeiro/2026 a março/2027**: recebimentos de particulares, pacotes, convênios e aparelhos auditivos, contas da clínica, impostos e fechamentos dos profissionais. Até o dia de hoje os lançamentos estão pagos ou recebidos (com poucos vencidos, para mostrar a cobrança); depois de hoje, só previstos. Os recibos fictícios usam números a partir de 900001, para não gastar a numeração real;
- todos os status: realizado, confirmado, agendado, faltou, falta reposta com encaixe, cancelado e remarcado;
- o próximo dia de atendimento com alguns lembretes já enviados e a maioria pendente (para treinar a tela Lembretes).

Tudo que ele cria é marcado (pacientes com código `DEMO-…`, profissionais e convênios com "(fictício)" no nome) e pode ser apagado sem afetar o resto. Rodar de novo recria tudo com as datas a partir de hoje.

**Segurança:** se o banco tiver pacientes reais, o script não faz nada. Nunca rode com `--forcar` na instalação de produção de um cliente.

## No computador com Docker (Windows, PowerShell)

Dentro da pasta do sistema, depois de atualizar (`docker compose --env-file clientes\<cliente>\.env up -d --build`):

```powershell
# criar (ou recriar) os dados fictícios
docker compose --env-file clientes\inayara-curti\.env run --rm migrate npm run demo:criar

# criar (ou recriar) só o financeiro fictício, sem mexer nos pacientes nem na agenda
docker compose --env-file clientes\inayara-curti\.env run --rm migrate npm run demo:financeiro

# apagar só os dados fictícios
docker compose --env-file clientes\inayara-curti\.env run --rm migrate npm run demo:limpar
```

Se aparecer o aviso de pacientes reais e você tiver certeza de que é uma instalação de teste:

```powershell
docker compose --env-file clientes\inayara-curti\.env run --rm migrate npm run demo:criar -- --forcar
```

## Em desenvolvimento (sem Docker)

```bash
CLIENTE=inayara-curti npm run demo:criar
CLIENTE=inayara-curti npm run demo:financeiro
CLIENTE=inayara-curti npm run demo:limpar
```

## Convênios fictícios

`npm run demo:convenios` (re)cria só as autorizações, os lotes, os recebimentos e as glosas dos convênios fictícios, sem mexer em pacientes nem na agenda. `demo:criar` já inclui essa parte e `demo:limpar` a remove.

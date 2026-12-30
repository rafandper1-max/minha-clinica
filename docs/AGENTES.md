# Agentes de gestão

Menu **Agentes**. Dez agentes conferem a clínica inteira a cada vez que a tela abre e mostram o que está errado, quanto custa e o que fazer. O resumo aparece também em **Hoje** e no **Painel**.

São regras fixas sobre os dados do sistema: não usam IA, não têm custo e nenhum dado sai do servidor. Eles **não alteram nada, não pagam e não enviam mensagens**. Só enxergam o que foi registrado no sistema.

## Quem são e quem vê

| Agente | O que não deixa passar | Quem vê |
|---|---|---|
| Caixa | Atendido e não recebido (180 dias), recebido por atendimento cancelado, recebimento repetido ou acima do preço, caixa não fechado | Dono, administrador, secretária, financeiro |
| Auditor Financeiro | Contas vencidas ou repetidas, dinheiro contado diferente, caixa alterado depois de fechado, saldo previsto negativo, pacote com cobrança diferente do preço, estornos, atendimento com valor zero, recebimento sem CPF | Dono e administrador |
| Auditor de Repasses | Repasse pago sem aprovação, fechamento que não bate com os atendimentos, atrasado, à espera de aprovação, período não fechado, profissional sem valor | Dono e administrador |
| Auditor de Convênios | Prazo de faturamento acabando, atendimento que viraria glosa, lote atrasado, glosa sem tratamento, pagamento parcial ou a maior, faturado sem ter sido realizado | Dono e administrador |
| Pacotes e Autorizações | Convênio nos próximos 7 dias sem autorização ou carteirinha válida, sessões além do pacote ou da validade, pacote acabando sem aviso | Dono, administrador, secretária, financeiro |
| Agenda | Atendimento passado sem registro, paciente em horário bloqueado ou com cadastro inativo, pedido de remarcação sem resposta, horário repetido, sem confirmação | Dono, administrador, secretária |
| Satisfação | Mensagem sem resposta há 2 horas, espera de mais de 15 minutos, nota de 0 a 6 sem retorno, atrasos e faltas frequentes, avaliação que não virou tratamento | Dono, administrador, secretária |
| Prontuário | Atendimento sem evolução e registro sem assinatura há mais de 2 dias (só a quantidade por profissional, nunca o conteúdo) | Só o dono |
| Cadastro e LGPD | Paciente sem telefone, menor sem responsável, ficha repetida ou incompleta, sem consentimento | Dono, administrador, secretária |
| Segurança e Configuração | Profissional inativo com acesso, dono sem verificação em duas etapas, senha provisória antiga, serviço com preço zero | Dono e administrador |

## Níveis

- **Resolver já** (vermelho): perda de dinheiro ou paciente mal atendido se nada for feito.
- **Atenção** (amarelo): resolver nesta semana.
- **Para melhorar** (azul): sem urgência.

## Rotina sugerida

1. **Recepção, no começo e no fim do dia:** zerar o vermelho dos seus agentes.
2. **Dono ou administrador, uma vez por dia:** olhar o resumo no Painel. Uma vez por semana, abrir os três auditores e a lista *Já conferidos*.

## Tirar um item da lista

O item some sozinho quando o problema é corrigido. Se está certo do jeito que está (cortesia, acordo), clique em **Conferido** e escreva o motivo.

- Item vermelho volta em 7 dias e os outros em 30, se nada mudar. Se o valor ou o dado mudar, volta na hora.
- Nota baixa, diferença de caixa e estorno não voltam: o motivo escrito é o registro do que foi feito.
- Item de dinheiro só sai da lista com o dono ou o administrador. A recepção vê, mas não esconde.
- Tudo fica em *Já conferidos* (quem, quando e por quê) e na Auditoria, e pode voltar para a lista.

Se um agente não conseguir conferir, a tela avisa. Ausência de aviso nunca é confundida com "tudo certo".

## Limites

- Os agentes só rodam quando alguém abre o sistema; não mandam alerta sozinhos. O botão **Mandar resumo no WhatsApp** abre a mensagem pronta, só com totais, sem nome de paciente.
- Erro que não deixa rastro no sistema (dinheiro recebido e nunca lançado de um atendimento não registrado, por exemplo) não aparece. Por isso o primeiro item da rotina é não deixar atendimento passado sem registro.

## Para quem desenvolve

- `src/lib/agents/catalog.ts`: agentes, perfis, níveis e regra do *Conferido* (sem banco). `checks.ts`: as conferências. `run.ts`: execução e resumo de 5 minutos.
- Nova conferência: acrescente um grupo em `checks.ts` com `check` único. Mudar um `check` já usado faz os itens conferidos voltarem.
- Tabela `AgentReview`: guarda só o que foi conferido por uma pessoa.

# Convênios: antiglosa, lotes e conciliação

**Financeiro → Convênios.** Visível para Proprietário e Administrador. O sistema confere e registra; ele não envia nada ao convênio e não movimenta dinheiro.

## Antes de começar

1. **Configurações → Convênios**: o que o contrato exige (guia, autorização, carteirinha, documentos), prazo para faturar e prazo de pagamento.
2. **Configurações → Tabela de preços**: valor e código de cada serviço no convênio.
3. **Ficha do paciente**: carteirinha e, em *Pacotes e autorizações*, a autorização do convênio com número, validade e quantidade de sessões.

## 1. A faturar (antiglosa)

Aparecem os atendimentos **realizados** por convênio que não estão em nenhum lote. Pacote particular e cortesia não entram.

| Sinal | O que significa | Exemplos |
|---|---|---|
| Verde | Pode ir para o lote | |
| Amarelo | Alguém precisa conferir e escrever o motivo | valor diferente da tabela, serviço sem código, mesmo serviço duas vezes no dia, paciente já pagou no caixa, contrato não cadastrado |
| Vermelho | Não pode ser faturado até corrigir | falta guia, autorização ou documento; autorização ou carteirinha vencida; sessões acima do autorizado; procedimento diferente do autorizado; serviço fora da tabela; prazo vencido |

- **Conferir** abre os dados do atendimento. Guia e autorização vêm da ficha; o que for digitado aqui vale só para o atendimento, ou para os outros do mesmo serviço se marcar *Aplicar*.
- A conferência do amarelo vale para aquele dado: se o valor mudar, o sistema pede de novo.
- **Prazo vencido** só o proprietário libera, com justificativa.

## 2. Lotes

1. **Montar lote** junta os atendimentos verdes marcados.
2. Baixe a planilha do lote e envie pelo portal do convênio.
3. **Registrar envio** confere tudo de novo, trava os valores e lança o total em *Contas a receber*, com vencimento pelo prazo do contrato (30 dias se não houver).
4. **Registrar recebimento**: copie do demonstrativo o valor pago de cada atendimento e a glosa, se houver. Pode haver vários recebimentos por lote.

Lançou errado? **Estornar** desfaz o recebimento. Lote sem recebimento pode ser cancelado, e os atendimentos voltam para *A faturar*. O lançamento do lote em Contas a receber só muda por aqui.

## 3. Conciliação

Compara tabela, faturado e recebido, atendimento por atendimento. Abre só com divergências: não faturado, atrasado, pago parcial (possível glosa), glosa a tratar ou em recurso, pago a maior e pago com valor diferente da tabela.

**Tratar glosa**: *A tratar*, *Em recurso* ou *Aceita (perda)*. A glosa aceita sai de Contas a receber. Se o convênio pagar depois, registre como recebimento: o valor entra como recuperado.

## 4. Relatório

Por convênio: realizado, não enviado, faturado, recebido, pendente, glosado, recuperado, perdido e % de glosa; e glosas por motivo. O período é o da data do atendimento. A planilha traz o histórico completo.

## Fora desta versão

Arquivo XML no padrão TISS, leitura automática do demonstrativo e envio pelo portal do convênio.

## Para quem desenvolve

- Regras: `src/lib/antiglosa.ts`; situação do dinheiro: `src/lib/conciliation.ts` (as duas sem banco). Operações: `src/lib/billing.ts`.
- Um atendimento só fica em um lote ativo (índice parcial `InsuranceClaim_active_appointment`).

# Oportunidades (v0.5)

Tela **Oportunidades** (menu do Proprietário, Administrador e Secretária): o que a recepção pode fazer hoje para trazer receita. Nada é enviado sozinho: o botão WhatsApp abre a conversa com a mensagem pronta e a pessoa confere e envia.

| Bloco | O que mostra | Ação |
|---|---|---|
| Horários liberados (14 dias) | Atendimentos cancelados ou remarcados cujo horário continua livre, com quem da lista de espera aceita aquele profissional, dia e turno | WhatsApp com o modelo "Oferta de encaixe", "Ofereci", "Encaixado" |
| Avaliaram e não começaram | Avaliações (serviço do tipo Avaliação) dos últimos 120 dias sem nenhum atendimento depois | WhatsApp "Depois da avaliação", "Marcar contatado" (some por 30 dias) |
| Pacientes para chamar de volta | Já atendidos, sem nada marcado, sem vir há mais de N dias (padrão 60, até 2 anos) | WhatsApp "Sentimos sua falta", "Marcar contatado" |
| Lista de espera | Quem aguarda vaga, do mais antigo ao mais novo. Inclusão pela ficha do paciente | "Encaixado", "Desistiu" |
| Aniversariantes | Próximos 7 dias, com a idade | WhatsApp "Feliz aniversário" |
| Pesquisa de satisfação | Atendidos nos últimos 7 dias (um por paciente, no máximo a cada 60 dias) | WhatsApp "Pesquisa de satisfação" com o link `/a/<código>`, "Marcar enviada" |
| Satisfação (90 dias) | NPS geral e por profissional, comentários | — |
| Origem dos pacientes (12 meses) | Pacientes novos por "Como conheceu a clínica", quantos foram atendidos e quanto pagaram | — |

## Pesquisa de satisfação

- O link é assinado (como o de confirmação, com outra chave) e não serve no lugar dele. Página pública, sem login, sem dados além do primeiro nome e do profissional.
- Aceita resposta até 30 dias depois do atendimento; a nota pode ser corrigida por 2 dias.
- Nota 9 ou 10: aparece o convite "Avaliar no Google" se o link estiver em Configurações › Oportunidades.
- NPS = % de notas 9-10 menos % de notas 0-6.

## Configurações › Oportunidades

- Dias para considerar o paciente parado (15 a 730).
- Link de avaliação do Google (só https).
- Opções de "Como conheceu a clínica" (uma por linha).

## Produtos e serviços: código NBS

Novo campo **Código NBS** no cadastro de serviços. Na NFS-e nacional da reforma tributária, é o código do serviço que dá direito à redução de 60% de IBS/CBS para serviços de saúde. O código sai também na planilha mensal do Receita Saúde/NFS-e (coluna "Código NBS"). Confirme o código de cada serviço com o contador.

## Modelos de mensagem novos

Entram pela carga inicial (seed) só se ainda não existirem: `pos_avaliacao`, `retorno`, `aniversario`, `pesquisa`. Novo campo `{link_avaliacao}`.

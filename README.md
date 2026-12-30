# Minha Clínica

Sistema de gestão para clínicas de fonoaudiologia e psicologia, pensado como **modelo replicável**: o mesmo código atende vários clientes, cada um na sua própria instalação, com seu nome, suas cores, salas, serviços e convênios.

Primeiro cliente: Instituto de Fonoaudiologia Inayara de Carvalho Curti (Ribeirão Preto - SP).

## O que já funciona (fase 1)

- **Agenda visual** dia/semana/mês, por profissional ou por sala, cores por especialidade/profissional/situação, clique para agendar e arraste para remarcar
- **Operação diária**: sugestão de horários cruzando profissional e sala, encaixe com autorização, bloqueios e jornada, aviso de chegada na tela do profissional, indicadores de faltas e tabela de preços por convênio ([docs/OPERACAO-DIARIA.md](docs/OPERACAO-DIARIA.md))
- **Configurações** com edição e desativação segura (nada é apagado) e auditoria do antes e depois
- **Importação** de pacientes, histórico e agenda por planilha Excel/CSV ([docs/IMPORTACAO.md](docs/IMPORTACAO.md))
- **Celular**: app instalável (PWA) e link da agenda para Google Agenda/iPhone
- **Verificação em duas etapas** (app autenticador) com códigos de recuperação
- **WhatsApp sem API**: botão na agenda e na ficha abre o WhatsApp de quem clicou com a mensagem pronta (confirmação, lembrete, encaixe, falta); modelos editáveis em Configurações; pode abrir no aplicativo ou direto no WhatsApp Web da recepção (aba fixa)
- **Produtos e serviços**: cadastro de consultas, avaliações, sessões, exames e produtos, com tipo, duração, preço e TUSS
- **Pacotes de sessões e autorizações de convênio**: sessões liberadas, usadas, agendadas e saldo na ficha do paciente; o sistema não deixa agendar além do saldo nem depois da validade; pacote particular gera as parcelas a receber
- **Agendamento recorrente**: toda semana, a cada 2 ou 4 semanas, em um ou mais dias da semana, por quantidade ou até uma data; pula datas ocupadas se você quiser; cancela a série de uma vez
- **Financeiro**: contas a pagar e a receber, fluxo de caixa mensal com saldo acumulado e previsões da agenda
- **Pagamento de profissionais** por hora, por atendimento ou por percentual: apuração automática pelos atendimentos realizados (mais horas fora da agenda), fechamento do período com demonstrativo, provisão no fluxo de caixa e **aprovação obrigatória do proprietário** antes do pagamento ([docs/FINANCEIRO.md](docs/FINANCEIRO.md))
- **Busca rápida** em qualquer tela (tecla `/` ou `Ctrl+K`, ou o botão Buscar no topo): acha paciente por nome, CPF, telefone ou @instagram e leva direto à ficha; também abre atalhos como Novo paciente e Novo agendamento
- **Cadastro rápido na agenda**: paciente novo ao telefone? Digite o nome no agendamento e clique em "Cadastrar" (nome + WhatsApp); o resto da ficha fica para depois. O sistema avisa quando o telefone já está em outra ficha, para não duplicar paciente
- **Formulários que não perdem o que foi digitado**: se o servidor recusar (CPF inválido, horário ocupado...), os campos continuam preenchidos para corrigir
- **Lembretes de amanhã**: lista os pacientes do próximo dia de atendimento e abre um por vez com a mensagem pronta, marcando quem já recebeu e quem confirmou

- Login com 7 perfis (Proprietário, Administrador, Secretária, Psicólogo, Fonoaudiólogo, Financeiro, Auditoria)
- Cadastro de pacientes: dados pessoais, contatos, responsável legal e financeiro, convênio e carteirinha com validade, consentimento LGPD
- Dados fictícios para demonstração: `npm run demo:criar` / `demo:financeiro` / `demo:limpar` (veja docs/DEMONSTRACAO.md)
- Busca por nome, CPF, telefone/WhatsApp em qualquer formato ou @instagram (base da identificação automática)
- Ficha do paciente com observações em destaque, próximos atendimentos, histórico e resumo de faltas
- Agenda por sala e profissional, sessões semanais recorrentes, **conflitos de sala e de profissional bloqueados no próprio banco**
- Jornada do atendimento: confirmação, chegada, início, fim
- Faltas: encaixe que compensa a falta, reagendamento, painel mensal com impacto financeiro (só perfis financeiros veem valores)
- Profissionais só veem os próprios pacientes
- Trilha de auditoria que não pode ser alterada nem apagada
- Instalação por Docker com HTTPS automático e backup diário

## Estrutura

```
clientes/<slug>/cliente.json   configuração de cada cliente (versionada)
clientes/<slug>/.env           segredos da instalação (gerado, NÃO versionado)
clientes/<slug>/backups/       backups diários (NÃO versionado)
prisma/                        modelo de dados, migrações e carga inicial
src/                           aplicação (Next.js + TypeScript)
scripts/                       instaladores e operação
deploy/                        proxy HTTPS e rotina de backup
docs/                          guias
tests/                         testes automáticos
```

## Guias

| Guia | Para quê |
| --- | --- |
| [docs/PUBLICACAO.md](docs/PUBLICACAO.md) | **Recomendado:** publicar na nuvem (Vercel + Neon, São Paulo), sem servidor |
| [docs/IMPLANTACAO.md](docs/IMPLANTACAO.md) | Instalar em um servidor, do zero |
| [docs/NOVO-CLIENTE.md](docs/NOVO-CLIENTE.md) | Replicar para um novo cliente |
| [docs/WHATSAPP-AUTOMATICO.md](docs/WHATSAPP-AUTOMATICO.md) | Ligar as confirmações e avisos automáticos pela Meta |
| [docs/GRAVACAO-IA.md](docs/GRAVACAO-IA.md) | Gravar a sessão e gerar o rascunho do prontuário com IA |
| [docs/SECRETARIA-VIRTUAL.md](docs/SECRETARIA-VIRTUAL.md) | O que a secretária virtual responde sozinha, como testar e ligar |
| [docs/AGENTES.md](docs/AGENTES.md) | Os agentes que conferem financeiro, convênios, agenda e satisfação |
| [docs/OPERACAO.md](docs/OPERACAO.md) | Backup, restauração, atualização, usuários |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Melhorias das próximas fases |
| [docs/DESENVOLVIMENTO.md](docs/DESENVOLVIMENTO.md) | Rodar e testar localmente |

## Regra de governança

Nenhum pagamento é executado automaticamente pelo sistema. Ele sugere, organiza e alerta; pagar exige aprovação explícita do proprietário.

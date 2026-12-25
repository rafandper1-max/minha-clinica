# Prontuário: histórico e diagnóstico por paciente

Onde o profissional vê e registra o histórico clínico de cada paciente.

## Telas
- **Hoje**: cada atendimento do profissional ganha o botão *Registrar evolução* (ou *Evolução ✓*), e um quadro lista os atendimentos dos últimos 30 dias ainda sem evolução.
- **Meus pacientes** (menu, só para usuários ligados a um profissional): pacientes vinculados, diagnóstico atual, nº de atendimentos, último e próximo, evoluções pendentes.
- **Ficha do paciente**: botão *Prontuário* e quadro *Diagnóstico atual*.
- **Prontuário** (`/pacientes/<id>/prontuario`): diagnóstico atual por profissional, atendimentos sem evolução, novo registro e histórico completo (filtro por profissional).

## Registro
Tipo (evolução, avaliação, anamnese, devolutiva, alta), texto da sessão, diagnóstico/hipótese diagnóstica com CID, conduta.
Pode ser ligado a um atendimento da agenda (um registro por atendimento) ou avulso. O diagnóstico do último registro do profissional já vem preenchido.

## Regras
- Só usuários com **cadastro de profissional ativo** leem e escrevem. Recepção, financeiro, auditoria e um proprietário sem cadastro de profissional não veem conteúdo clínico.
- **Rascunho**: só o autor vê, edita ou descarta. **Assinado**: imutável (trigger no banco); correção por **adendo** do autor.
- As **anotações** de **psicologia** (conselho CRP) são **sigilosas**: só psicólogos e o proprietário leem; o diagnóstico e os exames são compartilhados. Os demais registros são compartilhados com os profissionais que atendem o paciente.
- Abrir o prontuário, registrar, assinar e adendo ficam na Auditoria.

## Atualização (2026-12-21)
- **Proprietário** lê todos os registros assinados e exames de todos os atendimentos, inclusive os sigilosos (pedido do Rafa). Só escreve se estiver ligado a um profissional.
- **Histórico de todos os atendimentos**: linha do tempo com cada atendimento (status, sala, horários de chegada/início/fim, observação da agenda) e as anotações feitas no atendimento; filtros "só com anotações" e por profissional.
- **Histórico de exames**: audiometria, imitanciometria, BERA, processamento auditivo, avaliações, laudos externos; resultado, conclusão e link do laudo. Corrige só quem lançou.
- **Dados fictícios**: `npm run demo:criar` também cria anotações assinadas (com diagnóstico/CID) para os atendimentos realizados e exames (internos e externos). Os profissionais fictícios não têm usuário: veja entrando como proprietário.
- **Diagnósticos e exames compartilhados**: todo profissional do paciente vê todos os diagnósticos (com CID) e todos os exames assinados, inclusive os da psicologia. O sigilo da psicologia vale só para o texto das anotações da sessão e a conduta.
- **Gravação com IA** (2026-12-22): a sessão gravada vira rascunho, marcado como redigido com IA. Só o profissional assina. Regras em [GRAVACAO-IA.md](GRAVACAO-IA.md).

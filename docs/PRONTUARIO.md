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
- Registros de **psicologia** (conselho CRP) são **sigilosos**: só psicólogos leem. Os demais são compartilhados com os profissionais que atendem o paciente.
- Abrir o prontuário, registrar, assinar e adendo ficam na Auditoria.

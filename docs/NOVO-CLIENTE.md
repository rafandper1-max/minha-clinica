# Replicar para um novo cliente

O código é o mesmo para todos. O que muda por cliente fica em `clientes/<slug>/`.

## Passo a passo

1. **Escolha o slug** (minúsculas e hífens): ex. `clinica-voz-ativa`.
2. **Crie a configuração** a partir do modelo:
   ```bash
   ./scripts/novo-cliente.sh clinica-voz-ativa          # Linux/macOS
   scripts\novo-cliente.ps1 -Slug clinica-voz-ativa     # Windows
   ```
3. **Edite `clientes/clinica-voz-ativa/cliente.json`**:

   | Campo | O que colocar |
   | --- | --- |
   | `nome`, `nomeCurto` | Nome completo e nome curto (aparece no topo) |
   | `cores` | 4 cores da marca em hexadecimal; `primaria` é a cor dos botões |
   | `proprietario` | Nome e e-mail do primeiro login |
   | `especialidades` | Ex.: Fonoaudiologia, Audiologia, Psicologia, Neuropsicologia |
   | `salas` | Todas as salas, incluindo cabine audiométrica e sala sensorial |
   | `servicos` | Nome, especialidade, duração em minutos, preço particular, código TUSS (opcional) |
   | `convenios` | Operadoras atendidas, com registro ANS (opcional) |

4. **Versione a configuração** (sem segredos):
   ```bash
   git add clientes/clinica-voz-ativa/cliente.json && git commit -m "Cliente clinica-voz-ativa"
   ```
5. **Publique** na nuvem seguindo [PUBLICACAO.md](PUBLICACAO.md) (recomendado: um projeto Vercel + um banco Neon por clínica), ou instale em um servidor novo seguindo [IMPLANTACAO.md](IMPLANTACAO.md), passo 1 em diante:
   ```bash
   ./scripts/instalar.sh clinica-voz-ativa --dominio sistema.vozativa.com.br
   ```

## Regras do modelo

- **Um cliente, uma instalação.** Nunca coloque duas clínicas no mesmo banco.
- **Nada específico de cliente no código.** Se um cliente precisa de algo diferente, vira opção no `cliente.json` ou recurso para todos.
- **Segredos e backups nunca vão para o Git** (`.gitignore` já bloqueia `clientes/*/.env` e `clientes/*/backups/`).
- **Todos os clientes na mesma versão**, atualizados um de cada vez com `scripts/atualizar.sh` (ver [OPERACAO.md](OPERACAO.md)).
- Um teste automático valida todos os `cliente.json` a cada `npm test`.

## Vários clientes no mesmo servidor

É possível para clientes pequenos: cada instalação precisa de portas diferentes (`PORTA_APP`, `PORTA_HTTP`, `PORTA_HTTPS` no `.env`) e de um proxy na frente. O mais simples e seguro continua sendo **um servidor pequeno por cliente**.

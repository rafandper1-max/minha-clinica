# Desenvolvimento local

Requisitos: Node.js 22, PostgreSQL 16.

```bash
npm install
cp .env.example .env              # ajuste DATABASE_URL e SESSION_SECRET
npx prisma migrate dev            # cria as tabelas
CLIENTE=inayara-curti DEMO=1 SENHA_INICIAL_PROPRIETARIO=troque12345 npm run db:seed
CLIENTE=inayara-curti npm run dev # http://localhost:3000
```

Usuários de demonstração (com `DEMO=1`, senha `demo12345`): `recepcao@demo.local`, `fono@demo.local`, `psi@demo.local`.

Em desenvolvimento (HTTP), deixe `COOKIE_SECURE` vazio. Em produção ele é `1`.

## Testes

```bash
npm test               # unidade + integração com o banco (usa DATABASE_URL)
SKIP_DB=1 npm test     # só unidade
npx tsc --noEmit       # tipos
npm run build          # build de produção
```

Os testes de integração verificam: bloqueio de conflito de sala e de profissional, série semanal tudo-ou-nada, cancelamento liberando horário, encaixe compensando falta, reagendamento e imutabilidade da auditoria.

## Mudando o banco

1. Edite `prisma/schema.prisma`.
2. `npx prisma migrate dev --name descricao-da-mudanca`.
3. Regras que o Prisma não expressa (restrições, triggers) vão em SQL no arquivo de migração gerado.
4. As migrações são aplicadas automaticamente em cada cliente pelo serviço `migrate` na atualização.

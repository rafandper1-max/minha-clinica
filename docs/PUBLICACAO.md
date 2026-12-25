# Publicar na nuvem (Vercel + Neon, São Paulo)

Este é o jeito recomendado de colocar uma clínica no ar: sem servidor para cuidar, sem Docker e sem comandos. O sistema roda na **Vercel** (região São Paulo, `gru1`) e o banco de dados fica na **Neon** (Postgres gerenciado, região São Paulo, com histórico de 7 dias para restaurar). Cada vez que uma atualização entra na branch `main` do GitHub, todas as clínicas publicadas se atualizam sozinhas.

Uma clínica = um projeto na Vercel + um banco na Neon. Nunca duas clínicas no mesmo banco.

> A instalação em servidor próprio com Docker continua valendo: veja [IMPLANTACAO.md](IMPLANTACAO.md).

## Quanto custa (dezembro de 2026)

| Item | Preço | Observação |
| --- | --- | --- |
| Vercel Pro | US$ 20/mês | Inclui US$ 20 de uso por mês; uma clínica pequena cabe nisso. Um plano Pro serve para várias clínicas. |
| Neon Launch | ~US$ 5 a 15/mês por clínica | Paga pelo uso (US$ 0,106 por hora de computação e US$ 0,35 por GB). Desliga sozinho quando ninguém usa. |
| Domínio | já existe | Usamos um subdomínio do site da clínica, ex.: `sistema.inayaracurti.com.br`. |

Total para a primeira clínica: cerca de **US$ 25 a 35 por mês** (R$ 140 a 200). Cada clínica a mais soma só o banco dela.

Não use o plano gratuito da Neon com dados reais: ele guarda só 6 horas de histórico. O plano gratuito (Hobby) da Vercel não permite uso comercial.

## Antes de começar (uma vez só)

- [ ] **Repositório privado.** No GitHub, abra o repositório → *Settings* → role até *Danger Zone* → *Change repository visibility* → *Make private*.
- [ ] Contrato e termo de tratamento de dados (LGPD) assinados com a clínica.
- [ ] E-mail real do proprietário (o primeiro login).
- [ ] Acesso ao painel onde fica o DNS do domínio da clínica (Registro.br ou a empresa que hospeda o site).

## Passo 1. Criar a conta na Vercel

1. Acesse [vercel.com/signup](https://vercel.com/signup) e escolha **Continue with GitHub**, entrando com a sua conta do GitHub.
2. Quando perguntar o plano, escolha **Pro** e cadastre o cartão.
3. Em *Settings* → *Billing* → *Spend Management*, defina um alerta (ex.: US$ 50) para ser avisado de qualquer gasto fora do normal.

## Passo 2. Importar o projeto

1. No painel da Vercel, clique em **Add New… → Project**.
2. Em *Import Git Repository*, clique em **Install** / **Adjust GitHub App Permissions** e libere o repositório `minha-clinica`.
3. Clique em **Import** ao lado de `minha-clinica`.
4. Em **Project Name**, use o slug da clínica: `inayara-curti`.
5. **Ainda não clique em Deploy.** Abra *Environment Variables* e siga o passo 3.

## Passo 3. Variáveis do projeto

Cadastre estas variáveis. Marque só o ambiente **Production**.

| Nome | Valor |
| --- | --- |
| `CLIENTE` | o slug da pasta em `clientes/`, ex.: `inayara-curti` |
| `SESSION_SECRET` | um texto aleatório de 48+ caracteres (veja abaixo como gerar) |
| `PROPRIETARIO_EMAIL` | e-mail real do proprietário, que será o login |
| `SENHA_INICIAL_PROPRIETARIO` | uma senha provisória que **você** escolhe (mínimo 10 caracteres). O sistema obriga a trocar no primeiro acesso. |
| `APP_URL` | opcional: o endereço público do sistema, ex.: `https://sistema.inayaracurti.com.br`. Usado no link de confirmação que vai no WhatsApp. Sem ele, o sistema usa o endereço pelo qual a recepção está acessando. |
| `CRON_SECRET` e `WHATSAPP_*` | opcionais: só para as mensagens automáticas de WhatsApp. Veja [WHATSAPP-AUTOMATICO.md](WHATSAPP-AUTOMATICO.md). |
| `TRANSCRICAO_AWS_KEY_ID`, `TRANSCRICAO_AWS_SECRET` e `ANTHROPIC_API_KEY` | opcionais: só para a gravação da sessão com IA. Veja [GRAVACAO-IA.md](GRAVACAO-IA.md). |

Para gerar o `SESSION_SECRET` no Windows, abra o **PowerShell** e cole:

```powershell
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

Copie o resultado direto para a Vercel. **Não envie senhas nem esse texto por chat ou e-mail.** Guarde uma cópia num cofre de senhas: sem o `SESSION_SECRET`, a verificação em duas etapas dos usuários deixa de funcionar.

Agora clique em **Deploy**. A primeira publicação vai **falhar** avisando que falta `DATABASE_URL`: é esperado, o banco vem no próximo passo.

## Passo 4. Criar o banco (Neon, São Paulo)

1. No projeto, abra a aba **Storage** → **Create Database** → escolha **Neon** → **Continue**.
2. Em **Region**, escolha **São Paulo (sa-east-1)**. Isso mantém os dados no Brasil.
3. Em **Plan**, escolha **Launch** (o gratuito não serve para dados reais).
4. Desligue **Neon Auth** (o sistema já tem login próprio). Deixe o resto como está.
5. Dê o nome `inayara-curti-db` e clique em **Create**.
6. Conecte o banco ao projeto `inayara-curti`, ambiente **Production**, **sem prefixo** nas variáveis (devem ficar `DATABASE_URL` e `DATABASE_URL_UNPOOLED`).

## Passo 5. Publicar

1. Aba **Deployments** → nos três pontinhos da última publicação → **Redeploy**.
2. Em uns 3 minutos aparece **Ready**. No log você verá "Migrações do banco" e "Carga inicial", que criam as tabelas, salas, serviços, convênios e o proprietário.
3. Clique em **Visit**: o sistema abre num endereço `inayara-curti.vercel.app`.

## Passo 6. Domínio próprio

1. No projeto: **Settings → Domains** → digite `sistema.inayaracurti.com.br` → **Add**.
2. A Vercel mostra um registro **CNAME** para criar. Copie o valor exatamente como aparece.
3. No painel do DNS do domínio (Registro.br → *Domínios* → `inayaracurti.com.br` → *Editar zona*, ou no painel da hospedagem do site), crie:
   - Tipo: **CNAME**
   - Nome: **sistema**
   - Valor: o que a Vercel mostrou
4. Em minutos ou poucas horas a Vercel marca o domínio como **Valid** e ativa o HTTPS (cadeado) sozinha.

## Passo 7. Primeiro acesso do proprietário

1. Abra `https://sistema.inayaracurti.com.br` e entre com o `PROPRIETARIO_EMAIL` e a senha provisória.
2. Troque a senha quando o sistema pedir.
3. Em **Minha conta**, ative a **verificação em duas etapas** (aplicativo autenticador no celular).
4. Volte à Vercel → *Settings* → *Environment Variables* e **apague** `SENHA_INICIAL_PROPRIETARIO`. Ela só serve na primeira vez.
5. Em **Configurações**, revise salas, serviços, preços e convênios, e cadastre os outros usuários.

## Antes de colocar dados reais (obrigatório)

- [ ] 2FA do proprietário ativo (passo 7.3).
- [ ] **Backup testado.** No painel da Neon (*Storage* → banco → *Open in Neon*): **Backup & Restore** → restaure o horário de 10 minutos atrás **para uma branch nova**, confira que ela aparece com os dados, e apague a branch de teste. Assim você sabe que a restauração funciona antes de precisar dela.
- [ ] Na Neon, em *Settings*, confirme o histórico de restauração em **7 dias**.
- [ ] Repositório do GitHub privado.

## Atualizações

Não há nada a fazer: quando uma melhoria é aprovada e entra na `main`, a Vercel publica em todas as clínicas e aplica as migrações do banco antes. Se uma publicação falhar, a versão anterior continua no ar. Para voltar atrás manualmente: **Deployments** → publicação anterior → **Promote to Production**.

Só a `main` publica. Branches de trabalho (ex.: `claude/...`) não geram publicação e nunca tocam o banco.

## Replicar para outra clínica

1. Crie `clientes/<slug>/cliente.json` (veja [NOVO-CLIENTE.md](NOVO-CLIENTE.md)) e coloque na `main`.
2. Repita os passos 2 a 7 com um **novo projeto** na Vercel (nome = slug) e um **novo banco** na Neon.
3. `CLIENTE`, `SESSION_SECRET`, `PROPRIETARIO_EMAIL` e a senha provisória são **diferentes** para cada clínica.

## Limites e cuidados

- **Planilha de importação até 4 MB.** A Vercel limita o tamanho de cada envio a 4,5 MB. Planilhas maiores: divida em partes.
- **Primeiro acesso do dia** pode levar 1 ou 2 segundos a mais, porque o banco "acorda". Se incomodar, desligue o *scale to zero* na Neon (custa ~US$ 20 a mais por mês).
- **LGPD:** os dados ficam no banco em São Paulo e o sistema roda em São Paulo. Aceite os termos de tratamento de dados (DPA) da Vercel e da Neon nas configurações de cada conta e cite-os no contrato com a clínica como suboperadores.

## Se algo der errado

| Sintoma | O que fazer |
| --- | --- |
| Publicação falha com "Falta DATABASE_URL" | Faça o passo 4 (banco conectado ao ambiente Production, sem prefixo). |
| "Falta CLIENTE" ou "SESSION_SECRET" | Confira o passo 3 e faça Redeploy. |
| Login não aceita a senha provisória | O proprietário já tinha sido criado antes. Peça uma nova senha a quem tem acesso de administrador, ou fale com o suporte do sistema. |
| Domínio fica "Invalid Configuration" | Confira o CNAME (nome `sistema`, valor exatamente o da Vercel) e espere a propagação. |

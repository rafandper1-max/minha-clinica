# Implantação em um servidor (passo a passo)

> Prefere não cuidar de servidor? O caminho recomendado é publicar na nuvem: [PUBLICACAO.md](PUBLICACAO.md).

Cada cliente roda em uma instalação separada: seu próprio banco, seus próprios segredos e backups. Isso isola os dados de saúde de cada clínica (LGPD) e permite atualizar um cliente por vez.

## 0. Antes de começar

- [ ] Contrato e termo de tratamento de dados (operador LGPD) assinados com a clínica
- [ ] Encarregado (DPO) da clínica definido e política de privacidade no site
- [ ] Domínio para o sistema, ex.: `sistema.inayaracurti.com.br`
- [ ] E-mail do proprietário que será o primeiro login

## 1. Servidor

Recomendado: VPS Linux (Ubuntu 24.04) em região **São Paulo** (ex.: AWS Lightsail/EC2 sa-east-1, Magalu Cloud, Locaweb), 2 vCPU, 4 GB de RAM, 40 GB de disco. Para uma clínica pequena isso sobra.

```bash
# no servidor, como usuário com sudo
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # saia e entre de novo
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

Windows (servidor local na clínica): instale o Docker Desktop e use `scripts\instalar.ps1`. Para produção, prefira a nuvem: backup e disponibilidade ficam mais simples.

## 2. DNS

Crie um registro **A** do domínio (ex.: `sistema.inayaracurti.com.br`) apontando para o IP do servidor. Aguarde propagar (`ping sistema.inayaracurti.com.br`).

## 3. Código

```bash
git clone https://github.com/<sua-conta>/minha-clinica.git
cd minha-clinica
```

## 4. Configuração do cliente

Se o cliente já existe em `clientes/` (como `inayara-curti`), revise o `cliente.json`. Se é novo, veja [NOVO-CLIENTE.md](NOVO-CLIENTE.md).

Campos obrigatórios a revisar: `proprietario.email`, `salas`, `servicos` (duração e preço), `convenios`.

Importante: o `cliente.json` só preenche esses cadastros na **primeira** instalação (banco vazio). Depois disso, mudanças de salas, serviços, preços, convênios, especialidades e do proprietário se fazem em **Configurações**; atualizar o sistema nunca sobrescreve o que foi editado lá.

## 5. Instalação

```bash
./scripts/instalar.sh inayara-curti --dominio sistema.inayaracurti.com.br
```

O instalador:
1. Gera `clientes/inayara-curti/.env` com senhas aleatórias (banco, sessão, senha inicial).
2. Constrói as imagens e sobe banco, aplicação, proxy HTTPS e backup.
3. Aplica as migrações e a carga inicial (especialidades, salas, serviços, convênios, proprietário).
4. Mostra o endereço e a senha inicial do proprietário.

**Guarde uma cópia do `.env` em local seguro** (cofre de senhas). Sem ele não se restaura o sistema em outro servidor.

Para um ambiente de treinamento com dados fictícios, acrescente `--demo`.

## 6. Primeiro acesso

1. Entre com o e-mail do proprietário e a senha inicial.
2. Troque a senha (clique no seu nome no topo).
3. Em **Configurações**, crie os usuários: secretárias, fonoaudiólogos (com CRFa), psicólogos (com CRP). Cada um recebe uma senha provisória.
4. Confira salas, serviços e preços.
5. Cadastre ou importe os pacientes e comece pela agenda da semana seguinte.

## 7. Checklist de entrega ao cliente

- [ ] HTTPS ativo (cadeado no navegador)
- [ ] Senha do proprietário trocada
- [ ] Usuários criados e testados, um por pessoa (nunca login compartilhado)
- [ ] Primeiro backup gerado em `clientes/<slug>/backups` (no dia seguinte, ou rode `scripts/backup-agora.sh`)
- [ ] Cópia externa do backup configurada (ver [OPERACAO.md](OPERACAO.md))
- [ ] Teste de restauração feito em outro servidor
- [ ] Treinamento da recepção (agenda, faltas, encaixes) e dos profissionais

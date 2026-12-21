# Usar o sistema no celular

O Minha Clínica é um **aplicativo web instalável (PWA)**: não passa pela Play Store nem pela App Store. Cada pessoa abre o endereço da clínica no celular e instala em 1 minuto. Atualizações chegam sozinhas, junto com as do sistema.

## Requisito

O sistema precisa estar publicado num endereço com **HTTPS** (cadeado), por exemplo `https://sistema.inayaracurti.com.br` ou `https://inayara-curti.vercel.app`. Veja [PUBLICACAO.md](PUBLICACAO.md). Sem HTTPS o celular não oferece a instalação.

## Instalar

**Android (Chrome):** abra o endereço, entre com seu login e toque em **Instalar** no aviso azul do topo. Se o aviso não aparecer: menu ⋮ → **Instalar app** (ou *Adicionar à tela inicial*).

**iPhone (Safari):** abra o endereço no **Safari** (não no Chrome), entre com seu login, toque em **Compartilhar** (quadrado com seta para cima) → **Adicionar à Tela de Início** → **Adicionar**.

O ícone da clínica aparece na tela do celular e o sistema abre em tela cheia, como um app.

## O que muda no celular

- **Barra de baixo** com Hoje, Agenda, o botão **+** (novo agendamento), Pacientes e Financeiro/Caixa. O menu ☰ do topo continua com todas as páginas.
- **Agenda em lista**: cada atendimento é um cartão; tocar abre o painel com confirmar, chegada, WhatsApp e remarcar. O botão **Grade** mostra a grade por horário. A escolha fica salva no aparelho.
- **Hoje** e **Pacientes** em cartões, com botões do tamanho do dedo.
- Os campos não dão zoom ao tocar (iPhone) e o conteúdo respeita o entalhe e a barra de gestos.

## Segurança

O app não guarda dados de pacientes no aparelho: só a página "sem conexão" e o ícone. Sem internet ele mostra o aviso de sem conexão. Recomende a verificação em duas etapas (Minha conta) para quem usa o celular.

# Planos de Treinos

Site para montar planos de treino de goleiros e jogadores de linha, desenhar exercícios no campo (área, meio campo ou campo inteiro) com movimentos animados, imprimir a sessão e ver os treinos de outros treinadores. Cada pessoa cria uma conta com **usuário e senha**.

Site estático (GitHub Pages) + banco e login no Supabase (gratuito). Funciona no computador, no Android e no iPhone/iPad.

## Colocar no ar (cerca de 10 minutos)

### 1. Supabase
1. Crie uma conta em supabase.com e um projeto novo.
2. Em **SQL Editor**, cole o conteúdo de `supabase.sql` e clique em **Run**. O arquivo pode ser rodado de novo sem problema: **rode-o outra vez sempre que atualizar o site**, para receber as regras de segurança mais novas.
3. Em **Authentication > Providers > Email**, desligue **Confirm email** (o login usa usuário e senha, sem e-mail real).
4. Em **Project Settings > API**, copie a **Project URL** e a chave **anon public**.
5. Cole os dois valores em `config.js`.

A chave anon é pública por natureza. Quem protege os dados são as regras do `supabase.sql`: cada pessoa só altera o que é dela, a lista de atletas é privada, e treinos/exercícios só aparecem para outros se estiverem marcados como visíveis. O servidor também limita o tamanho de cada registro e define o nome do autor a partir da conta (não dá para se passar por outra pessoa).

> **Esqueceu a senha?** Como o login não usa e-mail real, não existe "recuperar senha". Quem administra o projeto pode redefinir em **Authentication > Users** no painel do Supabase.

### 2. GitHub Pages
1. Crie um repositório (ex.: `planos-de-treinos`) e envie estes arquivos para a raiz.
2. Em **Settings > Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
3. Em alguns minutos o site abre em `https://SEU-USUARIO.github.io/planos-de-treinos/`.

Se o navegador mostrar a versão antiga depois de uma atualização, recarregue a página (no celular, feche e abra de novo).

## Testar sem Supabase
Com `config.js` em branco o site abre em **modo demonstração**: contas e treinos ficam só no navegador. Serve para conhecer, mas não compartilha com outras pessoas.

## O que o site faz
- **Treinar**: sessões prontas (goleiros e jogadores de linha) com exercícios animados. Veja o passo a passo, correções e material, cronômetro com aviso sonoro e vibração ao terminar, e marque o que já foi feito.
- **Imprimir**: o botão *Imprimir* gera uma folha por exercício (desenho, objetivo, como fazer, correções e material).
- **Comunidade**: treinos e exercícios que outros treinadores deixaram visíveis. Mostra os 150 mais recentes e atualiza ao abrir a aba.
- **Atletas**: ficha privada com avaliação por fundamentos (goleiro ou jogador de linha) e sugestão de ciclo de 4 semanas.
- **Celular**: barra de navegação embaixo, campo em tela cheia e botões grandes. Pode ser adicionado à tela inicial (manifest incluso). O ícone usa SVG; no iPhone a tela inicial aceita melhor um PNG `apple-touch-icon`, que você pode adicionar se quiser.

## Como usar o editor
- **Novo exercício**, depois arraste as peças no campo.
- **+ Passo** cria o próximo movimento: arraste goleiro, bola e jogadores para onde devem ir.
- Peça selecionada: arraste a **bolinha branca** para girar, ou use ⟲/⟳ 45°. **Fazer curva** cria um losango amarelo que você arrasta para curvar o caminho.
- Peças: goleiro, zagueiro, lateral, volante, meia, ponta, atacante, treinador, bola, bola parada, cone e mini-gol.
- Ao sair com alterações não salvas, o navegador avisa.

## Segurança
- Tudo que vem do banco é validado e limpo antes de aparecer na tela (evita código malicioso em treinos de terceiros).
- `index.html` tem uma política de segurança de conteúdo (CSP). Se você usar um domínio próprio no Supabase (que não termine em `supabase.co`), ajuste `connect-src` no `<meta http-equiv="Content-Security-Policy">`.

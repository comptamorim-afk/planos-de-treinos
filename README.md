# Planos de Treinos

Site para montar planos de treino para todas as posições, desenhar exercícios no campo (área, meio campo ou campo inteiro) com todas as posições, curvas e giros, e ver os treinos de outros treinadores. Cada pessoa cria uma conta com **usuário e senha**.

Site estático (GitHub Pages) + banco e login no Supabase (gratuito).

## Colocar no ar (cerca de 10 minutos)

### 1. Supabase
1. Crie uma conta em supabase.com e um projeto novo.
2. Em **SQL Editor**, cole o conteúdo de `supabase.sql` e clique em **Run**.
3. Em **Authentication > Providers > Email**, desligue **Confirm email** (o login usa usuário e senha, sem e-mail real).
4. Em **Project Settings > API**, copie a **Project URL** e a chave **anon public**.
5. Cole os dois valores em `config.js`.

A chave anon é pública por natureza. Quem protege os dados são as regras do `supabase.sql`: cada pessoa só altera o que é dela, a lista de atletas é privada, e treinos/exercícios só aparecem para outros se estiverem marcados como visíveis.

### 2. GitHub Pages
1. Crie um repositório (ex.: `planos-de-treinos`) e envie estes arquivos para a raiz.
2. Em **Settings > Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
3. Em alguns minutos o site abre em `https://SEU-USUARIO.github.io/planos-de-treinos/`.

## Testar sem Supabase
Com `config.js` em branco o site abre em **modo demonstração**: contas e treinos ficam só no navegador. Serve para conhecer, mas não compartilha com outras pessoas.

## Como usar o editor
- **+ Desenhar exercício**, depois arraste as peças no campo.
- **+ Passo** cria o próximo movimento: arraste goleiro, bola e jogadores para onde devem ir.
- Peça selecionada: arraste a **bolinha branca** para girar, ou use ⟲/⟳ 45°. **Fazer curva** cria um losango amarelo que você arrasta para curvar o caminho.
- Peças: goleiro, zagueiro, lateral, volante, meia, ponta, atacante, treinador, bola, bola parada, cone e mini-gol.

# Leitura de Medidores — guia de instalação

App para o time de campo registrar as leituras de água (e energia, se quiserem) escaneando o QR code de cada loja. A leitura chega validada para a administração, que vê o rateio do mês e exporta para Excel.

## Como funciona

- **Campo:** o técnico escaneia o QR com a câmera do celular → o formulário abre com a loja identificada → ele digita a leitura e tira a foto do visor → envia. Sem internet, a leitura fica guardada no celular e é enviada sozinha depois.
- **Validação na hora:**
  - leitura menor que a anterior → o técnico precisa dizer se foi erro, virada do relógio ou troca do hidrômetro;
  - consumo por dia muito acima ou abaixo da média → ele precisa confirmar.
- **Administração:**
  - painel do mês com o rateio por loja (m³ e %), os medidores pendentes e as leituras com alerta, com foto;
  - correção ou exclusão de leituras;
  - exportação em Excel (abas Rateio, Leituras e Pendentes);
  - cadastro e importação de medidores e impressão das etiquetas.

## Arquivos

| Arquivo | Para que serve |
|---|---|
| `config.js` | **Único arquivo que você edita**: endereço e chave do Supabase, nome da empresa, foto obrigatória, % do alerta |
| `schema.sql` | Cria o banco, as permissões e o espaço das fotos no Supabase |
| `index.html`, `app.css`, `app.js` | Telas |
| `calculo.js` | Regras de consumo, alerta e rateio |
| `backend.js` | Conversa com o Supabase (ou com o modo demonstração) |
| `fila.js`, `sw.js` | Funcionamento sem internet |

---

## Passo 0 — Conhecer no modo demonstração

Com o `config.js` vazio, o app abre em **modo demonstração**: medidores de exemplo, dados só no seu navegador e você como administrador. O jeito mais fácil de abrir é já publicar (passo 5) e testar pelo link. Abrir o `index.html` com dois cliques não funciona, porque o navegador bloqueia módulos JavaScript fora de um servidor.

## Passo 1 — Criar o banco no Supabase

1. Crie uma conta em <https://supabase.com>, de preferência com um **e-mail da empresa**, para o sistema não depender de uma pessoa.
2. **New project**. Escolha a região **South America (São Paulo)** e guarde a senha do banco.
3. No menu **SQL Editor** → **New query**, cole todo o conteúdo de `schema.sql` e clique em **Run**.

## Passo 2 — Usuários

1. **Authentication → Sign In / Providers**: desligue **Allow new users to sign up**. Assim só entra quem você cadastrar.
2. **Authentication → Users → Add user → Create new user**: informe e-mail e senha e marque **Auto Confirm User**. Crie:
   - o **seu** usuário;
   - um usuário para cada técnico. Se preferir, pode ser um usuário só para a equipe, mas aí o painel não mostra quem fez cada leitura.
3. Torne-se administrador: no SQL Editor, rode a linha abaixo trocando o e-mail.
   ```sql
   update public.perfis set papel = 'admin', nome = 'Elias'
   where id = (select id from auth.users where email = 'seu.email@empresa.com.br');
   ```
4. Para mudar o nome que aparece para cada técnico: **Table Editor → perfis → coluna nome**.

## Passo 3 — Ligar o app ao banco

Em **Project Settings → API** (ou **Data API / API Keys**), copie:
- **Project URL** → `SUPABASE_URL` no `config.js`
- **anon / publishable key** → `SUPABASE_ANON_KEY` no `config.js`

> Nunca use a chave **service_role / secret**. A chave publicável pode ficar no código, porque quem protege os dados são as regras do `schema.sql`: só usuário logado lê, só admin altera medidores e corrige leituras, e cada técnico só registra em nome próprio.

## Passo 4 — (opcional) Ajustes

No `config.js`:
- `NOME_EMPRESA`: aparece no topo do app;
- `FOTO_OBRIGATORIA`: `true` exige foto em toda leitura (recomendado, porque resolve qualquer contestação de lojista);
- `ALERTA_PCT`: a partir de quantos % de diferença da média o técnico precisa confirmar (padrão 50).

## Passo 5 — Publicar (GitHub Pages, grátis)

1. Crie uma conta ou organização no <https://github.com>, de preferência da empresa.
2. **New repository**, por exemplo `leituras`.
3. **Add file → Upload files**, arraste todos os arquivos desta pasta e clique em **Commit**.
4. **Settings → Pages**: em *Source* escolha **Deploy from a branch**, depois a branch **main** e a pasta **/ (root)**. Salve.
5. Em 1 ou 2 minutos o app estará em `https://SEU-USUARIO.github.io/leituras/`.

> Se o repositório for **público**, qualquer pessoa vê o código (mas não os dados, que ficam protegidos no Supabase). Com conta GitHub paga dá para usar repositório privado. Outra opção é pedir ao TI para hospedar estes arquivos no servidor da empresa: são só arquivos estáticos.

Toda vez que você alterar um arquivo, suba de novo do mesmo jeito. Os celulares pegam a versão nova sozinhos.

## Passo 6 — Cadastrar medidores e imprimir etiquetas

1. Entre com seu usuário de administrador → **Medidores → Importar lista**. Cole da planilha as colunas `Código · Loja · Local · Leitura inicial · Tipo`. Pode manter os **mesmos códigos das etiquetas atuais** (ex.: `SNS0TL10`).
2. **Leitura inicial** = a última leitura conhecida de cada medidor. É a base do primeiro consumo.
3. **Etiquetas → Imprimir**: 3 por linha em A4. Imprima em papel adesivo e proteja com plástico.

> As etiquetas antigas apontam para o sistema anterior, num endereço que não é de vocês. Por isso precisam ser **substituídas** pelas novas, mesmo mantendo o código.

## Passo 7 — No celular do técnico

1. Escanear qualquer etiqueta → fazer login uma vez.
2. (Recomendado) No navegador: **Compartilhar → Adicionar à Tela de Início** no iPhone, ou **⋮ → Instalar app** no Android. Assim ele abre como app e funciona melhor sem sinal.

## Rotina do mês

1. Durante o mês, a equipe faz as leituras. Em **Painel → Pendentes no mês → Copiar lista** você manda no WhatsApp o que falta.
2. Leituras com alerta aparecem destacadas, com foto. Corrija em **Editar**, se precisar.
3. **Exportar Excel** → copie a aba *Rateio* para a planilha de rateio.

O consumo de cada leitura (atual − anterior) conta no mês em que a leitura foi feita. Por isso, faça as leituras perto da mesma data todo mês.

## Custos e limites (plano grátis do Supabase)

- Banco de 500 MB e 1 GB para fotos. Cada foto fica com ~150–250 KB. Exemplo: 200 medidores × 12 meses ≈ 0,5 GB por ano de fotos.
- **Atenção:** no plano grátis, o Supabase **pausa projetos sem uso por cerca de uma semana**. Um app usado só uma vez por mês pode ser pausado: aí é preciso entrar no painel do Supabase e clicar em **Restore**. Para uso oficial, considere o plano Pro (cerca de US$ 25/mês). Confira os valores e regras atuais em <https://supabase.com/pricing>.

## Próximos passos possíveis

- Mandar as leituras direto para uma lista do SharePoint ou para a planilha no OneDrive, via Power Automate (precisa do conector HTTP, que é premium).
- Leitura automática do número pela foto (OCR).
- Aviso automático por e-mail ou WhatsApp quando houver consumo fora do padrão.

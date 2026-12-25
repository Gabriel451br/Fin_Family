# Fin Family

Controle financeiro simples da família: receitas e despesas fixas, lançamentos
variáveis com lista personalizada de categorias, painel com gráficos e
orçamento com projeção do mês — compartilhado entre os membros da família.
Funciona no navegador e pode ser instalado na tela inicial do iPhone.

**App no ar:** https://fin-family-app-theta.vercel.app

## Arquitetura

- **Next.js 16** (App Router, Server Actions) — um único app web responsivo,
  acessível de qualquer navegador (PC ou celular), sem necessidade de
  instalar nada.
- **Supabase Auth** — login/cadastro com email e senha.
- **Postgres** — banco gratuito hospedado no Supabase. Para não misturar com
  outros projetos da conta, todas as tabelas do Fin Family vivem num schema
  próprio (`fin_family`) dentro do projeto Supabase `cfo-ia`, totalmente
  isolado das tabelas desse outro app (schema `public`). O app se conecta
  diretamente ao Postgres (não via REST do Supabase) usando a
  `DATABASE_URL`, então o schema `fin_family` não precisa ser exposto na API
  do Supabase. A conexão usa uma role dedicada (`fin_family_app`) com
  permissão **apenas** no schema `fin_family` — ela não enxerga nenhuma
  tabela do CFO IA.
- **Vercel** — hospedagem (função em São Paulo, `gru1`, perto do banco — veja
  `vercel.json`), com deploy automático a cada push nesta branch
  (projeto `fin-family-app`, ligado ao GitHub).
- Toda a autorização (quem pode ver/editar o quê) é verificada no servidor,
  nas Server Actions, a partir das permissões de cada membro da família
  (tabela `fin_family.family_members`).

## Configuração

1. Copie `.env.example` para `.env.local`:

   ```bash
   cp .env.example .env.local
   ```

2. As variáveis `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   já vêm preenchidas (projeto `cfo-ia`, usado também para o Fin Family).
3. Preencha `DATABASE_URL` com a senha real do banco.

   **Importante:** use o modo **Transaction pooler** (porta 6543), nunca a
   conexão direta (`db.<ref>.supabase.co`) — ela só tem endereço IPv6 e não
   funciona a partir da Vercel. E **copie o host exato do painel do
   Supabase** (Project Settings → Database → Connection string →
   Transaction pooler); não "componha" o host assumindo `aws-0-<região>` —
   cada projeto é atribuído a um cluster específico do pooler (pode ser
   `aws-0`, `aws-1`, etc.), e usar o errado falha com
   `tenant/user ... not found`. Para este projeto (`pmezjrfauulpildtjxxe`,
   região `sa-east-1`), o host correto é `aws-1-sa-east-1.pooler.supabase.com`.

## Rodando localmente

```bash
npm install
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000).

No primeiro acesso: crie sua conta, depois crie a família (isso cria você
como proprietário(a) e já semeia um conjunto de categorias padrão de
despesa/receita/investimento). Em seguida, na página **Família**, convide
sua esposa/marido por email — isso gera um link de convite que você envia
por WhatsApp ou email; ao abrir o link ela/ele cria a conta (ou faz login)
e entra automaticamente na mesma família, vendo a mesma tela que você.

## Deploy (Vercel)

O app já está publicado e conectado ao GitHub: todo push nesta branch
dispara um novo deploy automaticamente, sem passos manuais. As variáveis de
ambiente ficam configuradas direto no projeto Vercel (`fin-family-app`).

Se precisar recriar o projeto do zero (por exemplo em outra conta):

1. Crie uma conta gratuita em [vercel.com](https://vercel.com) e importe o
   repositório `Gabriel451br/Fin_Family`.
2. Em **Environment Variables**, adicione as três variáveis do
   `.env.local` (veja a seção **Configuração** acima sobre a `DATABASE_URL`).
3. Em **Settings → Deployment Protection**, desative a "Vercel
   Authentication" (SSO) para o domínio público — senão só quem tem conta
   na mesma equipe Vercel consegue abrir o site.
4. Deploy. O Vercel dá uma URL pública acessível de qualquer navegador —
   PC ou celular, dentro ou fora de casa.

## Como o app funciona

Telas pensadas para o celular. Menu principal: **Painel · Contas · Lançar · Investir · Mais**.
Telas irmãs ficam em abas no topo: *Contas | Orçamento | Caixa* e *Investimentos | Planejamento*.
O menu *Mais* também guarda Extrato e banco, Categorias, Família e Configurações.

### Painel
Para o mês atual, de cima para baixo:

1. **Avisos de vencimento** — contas a pagar à mão que já venceram ou vencem em até 3 dias.
2. **Em caixa hoje** — Banco e VA/VR lado a lado, fatura do cartão em aberto e **saldo livre**
   (banco − fatura). É a posição real e não zera na virada do mês.
3. **Projeção do mês** — dois números: **Realizado** (saldo livre hoje) e **Projeção** (saldo
   livre no fim do mês). Em **Ver detalhes**: banco, VA/VR, fatura, gastos variáveis previstos
   pelo orçamento e a lista do que ainda vai cair ou sair. Conforme as datas passam e as contas
   são pagas, cada item sai da lista e entra no realizado.
4. **Resultado do mês** — receitas − despesas realizadas (inclui o que foi no cartão), com o
   ajuste de caixa levado da conciliação, se houver.
5. **Dicas para o seu dinheiro**: perfil dos últimos meses fechados (fixas, dia a dia e sobra) e
   avisos sobre orçamento, categorias que subiram, parcelas e reserva. Regras em `src/lib/tips.ts`.
6. Para onde foi o dinheiro (cada linha abre os gastos), o **orçamento do mês** e os últimos 6 meses.

Em meses passados/futuros o Painel mostra só o resultado, o gráfico e o orçamento (e, nos meses
futuros, a projeção do resultado).

### Lançar
Receitas e despesas variáveis: valor, **Pago com** (Conta, Cartão ou VA/VR — o app lembra a
última escolha), categoria da sua lista personalizada, data e quem gastou.
Compra no cartão conta como gasto na hora, mas só sai da conta quando a fatura é paga.

### Contas
Controle do mês das despesas fixas (aluguel, escola, IPVA…): **paga, atrasada, vence hoje, a
vencer**, total já pago e falta pagar. Toque em **Pagar** para informar data e valor (dá para
editar ou desfazer). Cada conta pode ser **mensal** ou **anual** e ter a forma de pagamento
**eu pago** (avisa o vencimento), **débito automático** ou **cartão de crédito** (cai na fatura
sozinha). As receitas fixas (salário, VA/VR…) ficam na mesma tela.

**Compras parceladas:** valor da parcela, próxima parcela e o fim (número de parcelas ou até uma
data). Aparecem como "Geladeira 4/10", mostram quanto falta e somem depois da última parcela.
Mudar valor ou forma de pagamento de um item vale deste mês em diante; os meses passados ficam
como estavam (o item antigo é encerrado e um novo continua).

### Caixa e conciliação (aba em Contas)
Saldo esperado da **conta** e do **VA/VR**, **fatura do cartão** e **saldo livre**.
*Conferir saldo* e *Conferir fatura* comparam com o valor real: a diferença vira ajuste (na
primeira vez, o saldo inicial). Também há *Pagar fatura* (sai da conta, abate a fatura sem
virar nova despesa), ajuste manual e histórico com desfazer. *Levar para o Painel* faz a
diferença entrar no resultado do mês como ajuste de caixa; o saldo do Caixa não muda.
Tabelas: `cash_adjustments`, `card_payments`.

### Orçamento
Limite mensal por categoria de despesa; vale a partir do mês atual e se repete até ser alterado.

### Investimentos
Reserva e aplicações de renda fixa: **RDB (caixinha)**, CDB, LCI, LCA, **Tesouro Prefixado** e
**Tesouro IPCA+**. Em *Como rende* você escolhe o indexador (veja abaixo). O cadastro pede o **valor**, a **data da aplicação** (padrão: hoje) e o tipo. Com vários
aportes e saques em datas diferentes, deixe a data de **hoje** e informe o saldo como aparece no
banco: o rendimento é contado a partir de hoje com o CDI de cada dia (a variação da Selic/CDI
entra na conta) e novos aportes/resgates são lançados daqui para frente. Com uma data passada
(um aporte só), o rendimento conta desde esse dia; "há quanto tempo está aplicado" só aparece
quando a data é hoje e apenas ajusta a estimativa de IR/IOF. O valor é **estimado por marcação na
curva** (sempre rotulado assim); *Informar saldo real* recalibra com o saldo do banco. Mostra
saldo bruto e líquido estimado (IR regressivo e IOF; LCI/LCA isentas), rendimento, % do CDI,
cobertura da reserva em meses de despesa e projeção de 3/6/12 meses. Selic, CDI e IPCA vêm da
API pública do Banco Central (cache em `market_rates`, atualizado em segundo plano para a tela
não esperar). Cálculo em `src/lib/investments.ts`.

**Indexadores (sempre por marcação na curva, isto é, pela taxa contratada, nunca pelo preço de
mercado):**
- **Pós-fixado (% do CDI):** CDI de cada dia útil × o percentual contratado.
- **Prefixado (% ao ano):** `(1 + taxa)^(1/252)` por dia útil, igual todo dia, sem depender do CDI.
- **Híbrido (IPCA + % ao ano):** o IPCA de cada mês é distribuído pelos dias úteis do mês e
  multiplicado por `(1 + taxa real)^(1/252)`. O IPCA mensal vem do Banco Central; enquanto o
  IBGE não divulga o mês corrente, usa o último IPCA conhecido e avisa que é **estimativa**. O
  histórico do IPCA é buscado sozinho desde a data da aplicação e fica em cache.
- Prefixado e IPCA+ exigem **vencimento**: depois dele o saldo para de render. IR regressivo e
  IOF seguem a mesma regra dos pós-fixados (LCI/LCA isentas; o Tesouro não considera a taxa de
  custódia da B3). *Informar saldo real* recalibra qualquer um deles.

### Fundos e Ações e ETFs (abas dentro de Investimentos)
Ações, FIIs, ETFs e BDRs a partir das **compras e vendas** que você registra (código, data,
quantidade, preço e taxas). O app calcula **posição, preço médio (com taxas), valor de mercado,
resultado, variação do dia** e o lucro já realizado nas vendas, e mostra o **Ibovespa** e a
divisão do patrimônio entre renda fixa, fundos e ações. Ao registrar um ativo novo, o código é
conferido na bolsa; vendas acima do que se tinha na data são recusadas.

**Cotações:** não existe API oficial gratuita da B3 em tempo real, então o app usa a
[brapi.dev](https://brapi.dev) (dados da B3), se a variável de ambiente `BRAPI_TOKEN` estiver
definida na Vercel (chave grátis no site), e o **Yahoo Finance** (sem chave) para o resto. As
cotações ficam em cache (`market_quotes`): 10 min durante o pregão e 6 h fora dele, atualizadas
em segundo plano; o botão *Atualizar cotações* força a busca. Podem ter atraso e não são oficiais.
Tabelas: `equity_trades`, `market_quotes`. Cálculo em `src/lib/equities.ts`.

**Rendimentos e dividendos:** o Yahoo Finance informa o valor por cota e a data-ex; o app multiplica
pela quantidade que a família tinha no dia anterior. É uma estimativa até alguém tocar em *Recebi*
(ou registrar à mão, ou importar da B3), quando vale o valor informado. *Recebi* pode lançar a
receita na conta; excluir o recebimento exclui também a receita. O histórico não mexe no caixa.
Para FIIs, o **valor patrimonial por cota** e os cotistas vêm do informe mensal da
[CVM](https://dados.cvm.gov.br/dataset/fii-doc-inf_mensal) (o rendimento mensal do informe não é
confiável e não é usado). Cache de 12 h para proventos e 3 dias para a CVM, em segundo plano. O
Funds Explorer não tem API pública; o detalhe do fundo só traz o link. Tabelas: `market_dividends`,
`market_facts`, `equity_income`. Cálculo em `src/lib/income.ts`, busca em `src/lib/data/fund-facts.ts`.

**Importar da B3:** a API da Área do Investidor só atende empresas, então o app lê o extrato de
*Negociação* baixado em Excel (ou as linhas coladas). Mostra o que achou antes de salvar, junta o
fracionário (PETR4F) com o lote padrão, ignora opções e não repete o que já está no app. O extrato de
*Movimentação* (ou *Proventos*) traz os rendimentos recebidos. Leitura em
`src/lib/b3-import.ts` e `src/lib/xlsx-read.ts`.

### Planejamento (aba em Investir)
**Metas** (valor, data, quanto guardar por mês e os passos), **perfil** do investidor em 6
perguntas, **carteira** de referência com percentual por classe (nunca por ativo) comparada com o
que você tem, e **simulador** de juros compostos. A carteira parte de percentuais fixos definidos
no app por perfil e prazo e se ajusta em até 5 pontos ao cenário da pesquisa Focus do Banco
Central. É educativo, não é recomendação. Tabelas: `financial_goals`, `investor_profiles`.
Cálculo em `src/lib/planning.ts`.

### Extrato e banco (menu *Mais*)
**Por arquivo (sem API):** envia o extrato da conta ou a fatura em OFX, CSV ou Excel, exportados do
app do banco. Os lançamentos vão para a mesma revisão da conexão automática e reenviar o mesmo
período não duplica. CPF, CNPJ e dados bancários são tirados da descrição e o arquivo não é guardado.
Leitura em `src/lib/bank-file.ts`. Saldos se conferem à mão no Caixa e em Investimentos.

**Conexão automática (opcional):** lê extrato, fatura e saldos do Nubank e de outros bancos pelo Open Finance, via
[Pluggy](https://github.com/pluggyai/meu-pluggy). Precisa de `PLUGGY_CLIENT_ID` e
`PLUGGY_CLIENT_SECRET` na Vercel; o passo a passo aparece na tela. Só leitura.

**Revisar extrato** (`/connections/review`): cada linha chega com uma categoria sugerida e só vira
lançamento quando alguém confirma.
- Sugestão: o que a família já escolheu para o mesmo lugar, depois o nome da categoria no texto,
  palavras conhecidas e, por fim, a categoria da Pluggy. Sem certeza, fica para a pessoa escolher.
- Já estava no app: compara com lançamentos (valor igual, até 3 dias), contas e receitas fixas,
  faturas pagas, parcelas e ajustes, para nada contar duas vezes.
- Pagamento de fatura, dinheiro entre contas próprias e caixinha não viram gasto. Estorno abate a
  fatura. Compra parcelada pode ser cadastrada inteira em Contas.
- Só entra o que aconteceu depois da última conferência do Caixa (conta e fatura, cada uma com a
  sua); sem conferência, desde o começo do mês em que conectou. Limite de 90 dias.
- Busca novidades em segundo plano ao abrir o app, no máximo a cada 6 horas.

Tabelas: `bank_connections`, `bank_positions`, `bank_transactions`. Regras em
`src/lib/bank-import.ts` (puro) e gravação em `src/lib/data/bank-import.ts`.

### Robustez (servidor sem estado)
Gravações em várias etapas usam `transaction()` de `src/lib/db/client.ts`, nunca `sql.begin`: o
cliente principal não encadeia consultas e, por isso, não abre transações.

Na Vercel a função "congela" entre acessos e conexões paradas com o banco podem morrer sem
aviso, deixando a página esperando até o limite de 300 s. Por isso o cliente do banco descarta
conexões ociosas (`idle_timeout`), usa uma consulta por vez em cada conexão (`max_pipeline: 0`,
porque o pooler do Supabase em modo transação pode travar com consultas empilhadas), cada etapa de Investimentos tem limite de tempo
(`src/lib/timeout.ts`) e cai para um valor padrão quando não é essencial, Painel, Caixa e
Investimentos têm tempo máximo de 25 s, e `src/app/(app)/error.tsx` mostra uma mensagem em
português com o código do erro. Etapas lentas ou que falham aparecem nos logs da Vercel
como `[lento]` / `[falha]`.

### Mais
Categorias (a lista personalizada), família (convites e permissões) e configurações.

### Regras de cálculo
- **Resultado do mês** = receitas realizadas − despesas realizadas (variáveis, fixas pagas ou
  automáticas, inclusive no cartão).
- **Saldo da conta** = receitas na conta − despesas na conta − faturas pagas + ajustes.
  Compras no cartão não saem da conta; vão para a **fatura em aberto**.
- **Projeção de caixa** = hoje + receitas fixas que ainda caem − contas que ainda saem
  (a pagar e débito automático) − fatura (aberta + contas no cartão) − orçamento ainda a gastar.
- Datas e "hoje" usam o fuso de Brasília.

**Família conjunta:** um login por pessoa, todos veem os mesmos dados. Papéis (proprietário,
administrador, membro, visualizador) com permissões ajustáveis por pessoa.

## Instalar no iPhone

Abra o endereço do app no **Safari** → botão de compartilhar → **Adicionar à Tela
de Início**. O app abre em tela cheia com o ícone da casa com gráfico (arquivo
`src/app/apple-icon.png`; o manifesto está em `src/app/manifest.ts`).

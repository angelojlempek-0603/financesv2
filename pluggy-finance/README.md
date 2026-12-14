# Minhas Finanças: app de análise com Pluggy

App em Next.js que lê suas contas conectadas na Pluggy e mostra:

- **Resumo**: patrimônio líquido, **pontos de atenção** automáticos (gasto fora do ritmo, categorias que subiram, orçamento estourado, limite do cartão, saldo previsto negativo), **saúde financeira** (custo fixo x variável, meses de reserva), fluxo mensal e evolução do saldo
- **Gastos**: orçamento por categoria com ritmo do mês, filtro por conta/cartão, categorias, gasto por dia da semana, lojas onde você mais gasta
- **Cartões**: limite, faturas calculadas pelo **ciclo de fechamento** (aberta, fechada e futuras, com as compras de cada uma), histórico e parcelas futuras
- **Previsão**: saldo projetado mês a mês (3 a 12 meses) somando renda recorrente, faturas futuras (lançado + parcelas + média de gastos), contas fixas detectadas e contas cadastradas, com alertas
- **Investimentos**: total, rendimento, divisão por tipo e por instituição
- **Extrato**: **calendário** com o gasto de cada dia e as contas previstas, ou lista com busca, filtros e intervalo de datas; toque numa transação para **anotar** ou **trocar a categoria**; exportação CSV
- **Configurações (⚙)**: dias de fechamento/vencimento por cartão, contas a pagar, renda esperada, orçamentos, contas ocultas, backup

> Configurações, observações e categorias trocadas ficam salvas no aparelho. Se você ligar o banco de dados (passo 4), elas também vão para o servidor e ficam iguais no celular e no PC.

Transferências entre contas suas, pagamento de fatura e aplicações ficam fora de "gastos" e "renda", para nada ser contado duas vezes.

Sem credenciais configuradas, o app abre em **modo demonstração** com dados fictícios.

---

## 1. Pegue as credenciais na Pluggy

1. No [Pluggy Dashboard](https://dashboard.pluggy.ai), vá em **Applications**. Copie o **Client ID** e o **Client Secret**.
2. Copie o **itemId** de cada conexão (um por banco). Ele aparece na lista de conexões do Dashboard. Se você conectou pelo **Meu Pluggy**, use o itemId da conexão "MeuPluggy" que aparece no Dashboard.

## 2. Publique de graça na Vercel (para usar no celular)

1. Crie um repositório **privado** no GitHub e suba esta pasta.
2. Em [vercel.com](https://vercel.com), clique em **Add New → Project**, escolha o repositório e, em **Environment Variables**, adicione:

| Variável | Valor |
|---|---|
| `PLUGGY_CLIENT_ID` | seu Client ID |
| `PLUGGY_CLIENT_SECRET` | seu Client Secret |
| `PLUGGY_ITEM_IDS` | itemIds separados por vírgula |
| `APP_PASSWORD` | uma senha forte, **obrigatória**, porque o link é público |
| `HISTORY_MONTHS` | `12` (opcional, máx. 24) |
| `MY_CPF` | seu CPF (opcional; ajuda a reconhecer PIX entre suas contas) |
| `MY_NAME` | seu nome como aparece no PIX (opcional) |

3. Clique em **Deploy**. Você recebe um link `https://seu-app.vercel.app`.

## 3. Instale no Android como app

Abra o link no Chrome do celular → menu **⋮** → **Adicionar à tela inicial / Instalar app**. Ele abre em tela cheia, com ícone próprio, como um app.

## 4. Ligue o banco de dados grátis (recomendado)

Serve para as configurações, notas e categorias ficarem iguais em todos os aparelhos e não se perderem.

1. Na Vercel, abra o projeto → aba **Storage** → **Create Database**.
2. Escolha **Upstash for Redis** (Marketplace), plano **Free**, e conecte ao projeto.
   A Vercel cria sozinha as variáveis `KV_REST_API_URL` e `KV_REST_API_TOKEN`.
3. Vá em **Deployments → ⋯ → Redeploy**.
4. No app, ⚙ deve mostrar **"☁ Sincronizado com o servidor"**. O que já estava no aparelho é enviado na primeira vez.

O plano grátis do Upstash (256 MB e 500 mil comandos/mês) sobra para uso pessoal. Só há cobrança se você cadastrar um cartão e mudar de plano.

## Atualização dos dados

Conexões feitas pelo **Meu Pluggy** são atualizadas automaticamente pelo próprio Meu Pluggy a cada 24 horas e não aceitam atualização manual. O app mostra, em Resumo → Conexões, de quando são os dados. O botão ↻ apenas busca na Pluggy o que já foi coletado.

## 5. Biometria (opcional, precisa do passo 4)

1. Abra o app **no celular**, entre com a senha e vá em **⚙ → Biometria → Ativar biometria neste aparelho**.
2. Confirme com a digital ou o rosto.
3. Escolha depois de quanto tempo com o app fechado ele pede de novo (de 1 minuto a 7 dias).

A partir daí, o app abre pedindo a biometria. A senha continua como reserva, em "Entrar com senha". Se trocar de celular, ative de novo no aparelho novo e remova o antigo na mesma tela.

## Rodar no computador (opcional)

```bash
cp .env.example .env.local   # preencha os valores
npm install
npm run dev                  # abre em http://localhost:3000
```

## Atualização dos dados

- O app guarda os dados em cache por 10 min. O botão **↻** busca de novo na Pluggy.
- **"Sincronizar com os bancos agora"** (aba Resumo) pede à Pluggy para atualizar cada conexão. Isso é útil porque conexões vindas do Meu Pluggy não se atualizam sozinhas do lado da sua aplicação.

## Segurança

- O Client Secret fica **só no servidor** (variáveis da Vercel). O navegador nunca o vê.
- O acesso é protegido por senha, com cookie httpOnly válido por 30 dias.
- Nunca suba o arquivo `.env.local` para o GitHub. O `.gitignore` já o exclui.

## Estrutura

```
app/api/data      → busca contas, transações, faturas e investimentos na Pluggy
app/api/refresh   → pede sincronização dos itens (PATCH /items/:id)
lib/pluggy.ts     → cliente da API Pluggy
lib/analytics.ts  → cálculos (fluxo, categorias, parcelas, etc.)
components/Dashboard.tsx → telas
```

## Quer um APK de verdade?

Dá para empacotar este mesmo app como APK com [Bubblewrap / PWABuilder](https://www.pwabuilder.com): basta colar o link da Vercel. O app continua dependendo do servidor, porque o Client Secret não deve ficar dentro do APK.

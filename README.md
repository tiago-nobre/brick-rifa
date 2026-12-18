# Brick Rifa — Rifa Solidária do Tijolo

Aplicativo web responsivo para rifa solidária de **01 a 1000**, com **Google Sheets** via **Google Apps Script** como banco de dados, pagamento via **Pix**, envio de confirmação pelo **WhatsApp** e hospedagem gratuita na **Vercel**.

---

## Índice

1. [Arquitetura e descrição detalhada do código](#1-arquitetura-e-descrição-detalhada-do-código)
2. [Funcionamento da tabela no Google Sheets (aba `Reservas`)](#2-funcionamento-da-tabela-no-google-sheets-aba-reservas)
3. [Como fica a tabela ao confirmar o pagamento](#3-como-fica-a-tabela-ao-confirmar-o-pagamento)
4. [Modos de operação do sistema](#4-modos-de-operação-do-sistema)
5. [Fluxo do aplicativo (comprador e administrador)](#5-fluxo-do-aplicativo-comprador-e-administrador)
6. [Configuração passo a passo (Google Sheets + Apps Script + Vercel)](#6-configuração-passo-a-passo-google-sheets--apps-script--vercel)
7. [Solução de problemas](#7-solução-de-problemas)
8. [Personalização centralizada e testes](#8-personalização-centralizada-e-testes)

---

## 1. Arquitetura e descrição detalhada do código

O projeto não utiliza frameworks pesados nem etapa de build: funciona com HTML/CSS/JavaScript ES Modules no navegador e Serverless Functions em Node.js na Vercel.

```text
brick-rifa/
├── api/                          # Rotas serverless executadas na Vercel (lado servidor)
│   ├── _lib/
│   │   ├── config.js             # Reexporta RIFA_CONFIG para uso no servidor
│   │   └── sheets.js             # Comunicação HTTPS com o Apps Script, modo mock e diagnóstico
│   ├── health.js                 # GET /api/health — verifica configuração e conexão com a planilha
│   ├── numeros.js                # GET /api/numeros — retorna apenas status (sem dados pessoais)
│   └── reservas.js               # POST /api/reservas — valida campos e grava reserva com lock
├── google-apps-script/
│   └── Code.gs                   # Web App que lê/grava na planilha e gerencia triggers/locks
├── public/                       # Arquivos estáticos servidos pelo navegador
│   ├── config/
│   │   └── rifa.config.js        # Configuração centralizada (preço, Pix, WhatsApp, textos)
│   ├── js/
│   │   ├── api.js                # Cliente HTTP (fetch) para /api/numeros e /api/reservas
│   │   ├── app.js                # Controlador da interface (grade, filtros, 3 passos, timer)
│   │   └── domain.js             # Regras puras compartilhadas (formatação, validação, expiração, WhatsApp)
│   ├── favicon.svg               # Logotipo vetorial colorido (tijolo + coração solidário)
│   ├── index.html                # Estrutura semântica dos 3 passos
│   └── styles.css                # Layout responsivo (paleta bege, marrom-tijolo e laranja)
├── tests/
│   ├── api.test.js               # Testes das rotas serverless em modo mock
│   └── domain.test.js            # Testes das regras de negócio (formatação, validação, 2h, WhatsApp)
├── .env.example                  # Modelo de variáveis de ambiente
├── package.json                  # Define "type": "module" (zero dependências externas)
└── vercel.json                   # Cabeçalhos Cache-Control: no-store para /api/*
```

### Papel de cada módulo principal

- **`public/js/domain.js` (regras compartilhadas cliente + servidor):**
  - `formatRaffleNumber` e `formatNumberList`: formata `1..99` com dois dígitos (`01`..`99`), mantém `100..1000` sem quebra e ordena em ordem crescente.
  - `validateReservationInput`: exige pelo menos 1 número válido, nome completo com no mínimo duas palavras e telefone com DDD apenas numérico (10 ou 11 dígitos, sem DDD iniciado por `0`).
  - `deriveNumberStatuses` e `isReservationActive`: calcula o estado efetivo dos números considerando a expiração de **2 horas** a partir de `data_hora`.
  - `pickRandomAvailableNumbers`: sorteia números disponíveis sem repetir e avisa se a quantidade pedida exceder o total disponível.
  - `buildWhatsAppMessage` e `buildWhatsAppUrl`: monta e codifica (`encodeURIComponent`) a mensagem pronta para `https://wa.me/5527997317564?text=...`.
- **`api/_lib/sheets.js` (ponte segura com o Google Sheets):**
  - Mantém `GOOGLE_APPS_SCRIPT_URL` e `APPS_SCRIPT_SECRET` exclusivamente no servidor da Vercel (`process.env`).
  - Trata redirecionamentos `301/302/303` do Google Apps Script manualmente (`fetchFollowingAppsScriptRedirects`) e diagnostica páginas HTML caso a implantação esteja mal configurada (`diagnoseHtmlResponse`).
- **`google-apps-script/Code.gs` (camada de banco de dados):**
  - `setupSheet()`: cria e formata a aba `Reservas`.
  - `doPost(e)`: autentica `API_SECRET` e executa `getStatus` ou `createReservation`.
  - `handleCreateReservation_`: usa `LockService.getScriptLock()` (`waitLock(15000)`) para impedir que duas pessoas reservem o mesmo número ao mesmo tempo.
  - `onEdit(e)`: trigger automático que preenche `data_pagamento` quando o administrador altera `status` para `pago`.

---

## 2. Funcionamento da tabela no Google Sheets (aba `Reservas`)

O banco de dados fica em uma única aba chamada **`Reservas`**, com **uma linha por reserva** e as seguintes colunas:

| Coluna | Nome | Formato na planilha | Quem preenche | Descrição |
|---|---|---|---|---|
| **A** | `id_reserva` | Texto (`@`) | Sistema (`Code.gs`) | Identificador único gerado automaticamente no formato `BR-AAAAMMDD-HHMM-XXXX`. |
| **B** | `data_hora` | `dd/MM/yyyy HH:mm:ss` | Sistema (`Code.gs`) | Data e hora exata da criação da reserva (fuso `America/Sao_Paulo`). Base para o prazo de 2 horas. |
| **C** | `nome` | Texto | Comprador (via app) | Nome completo validado (mínimo duas palavras). |
| **D** | `contato` | Texto (`@`) | Comprador (via app) | Telefone com DDD apenas dígitos (10 ou 11 números). Formato texto preserva zeros à esquerda. |
| **E** | `numeros` | Texto (`@`) | Sistema (`Code.gs`) | Números reservados em ordem crescente separados por vírgula (ex.: `03, 17, 250`). Formato texto evita que `03` vire `3`. |
| **F** | `quantidade` | Inteiro (`0`) | Sistema (`Code.gs`) | Quantidade total de números daquela reserva. |
| **G** | `valor_total` | `R$ #,##0.00` | Sistema (`Code.gs`) | Valor calculado (`quantidade × 25`). |
| **H** | `status` | Texto | Sistema / Admin | Estado atual: `reservado`, `pago`, `expirado` ou `cancelado`. |
| **I** | `data_pagamento` | `dd/MM/yyyy HH:mm:ss` | Automático (`onEdit`) / Admin | Data e hora da confirmação do pagamento pelo administrador. |

### Regras de status e disponibilidade

Cada linha na tabela produz um efeito imediato na grade exibida aos compradores:

| Valor na coluna `status` | Condição de tempo (`data_hora`) | Estado na grade do app | Pode ser selecionado? |
|---|---|---|---|
| `reservado` | Menos de **2 horas** desde `data_hora` | **Reservado** (marrom + relógio) | Não |
| `reservado` | **2 horas ou mais** desde `data_hora` | **Disponível** (bege) — e o `Code.gs` atualiza a célula para `expirado` | Sim |
| `pago` | Qualquer data/hora | **Vendido** (cinza-bege + `✕`) | Não |
| `expirado` | Qualquer data/hora | **Disponível** (bege) | Sim |
| `cancelado` | Qualquer data/hora | **Disponível** (bege) | Sim |

> **Expiração automática na planilha:** sempre que o app consulta os números (`getStatus`, quando consegue lock rápido de 500 ms) ou cria uma nova reserva (`createReservation`, com lock garantido), o `Code.gs` verifica todas as linhas `reservado` com mais de 2 horas e grava **`expirado`** na coluna `H` (`status`).

> **Privacidade:** a rota `GET /api/numeros` devolve ao navegador **somente** as listas de números `reserved` e `paid` e as contagens. Nomes, telefones e códigos de reserva de outros compradores nunca são enviados ao navegador.

---

## 3. Como fica a tabela ao confirmar o pagamento

Quando o comprador conclui a reserva pelo aplicativo, a linha entra na aba `Reservas` assim:

**Antes da confirmação (logo após a reserva no app):**

| id_reserva | data_hora | nome | contato | numeros | quantidade | valor_total | status | data_pagamento |
|---|---|---|---|---|---|---|---|---|
| `BR-20261205-0015-K7M2` | `05/12/2026 00:15:10` | `Maria da Silva` | `27999998888` | `03, 17, 250` | `3` | `R$ 75,00` | **`reservado`** | *(vazio)* |

**Como o administrador confirma o pagamento:**

1. O comprador clica em **"Avisar o administrador pelo WhatsApp"** e envia a mensagem pronta com código, nome, números e valor.
2. O administrador confere o recebimento do Pix (`R$ 75,00`) na conta bancária de **Marco Antonio Hygino Barcellos**.
3. Na planilha do Google Sheets, o administrador localiza a linha pelo `id_reserva` (ou nome/números) e altera **apenas a coluna `H` (`status`)** de `reservado` para **`pago`**.
4. Assim que você aperta `Enter` na célula:
   - O gatilho `onEdit(e)` do `Code.gs` normaliza o texto para `pago` (minúsculo) e **preenche automaticamente a coluna `I` (`data_pagamento`)** com a data e hora atual (caso ainda esteja vazia).

**Depois da confirmação (como a linha fica na planilha):**

| id_reserva | data_hora | nome | contato | numeros | quantidade | valor_total | status | data_pagamento |
|---|---|---|---|---|---|---|---|---|
| `BR-20261205-0015-K7M2` | `05/12/2026 00:15:10` | `Maria da Silva` | `27999998888` | `03, 17, 250` | `3` | `R$ 75,00` | **`pago`** | **`05/12/2026 00:22:41`** |

- Na próxima atualização automática da grade (a cada 30 segundos, ao voltar para a aba ou ao clicar em **Atualizar**), os números `03`, `17` e `250` passam a aparecer como **Vendidos** (`✕`) permanentemente e nunca expiram.
- Se uma reserva for cancelada manualmente antes do pagamento, basta alterar `status` para **`cancelado`** — os números voltam a ficar disponíveis na hora.

---

## 4. Modos de operação do sistema

O sistema possui três modos de operação controlados por variáveis de ambiente no servidor (`api/_lib/sheets.js`):

### A) Modo Produção (Vercel + Google Sheets via Apps Script) — *Padrão*
- **Quando atua:** quando `USE_LOCAL_MOCK` não está definido (ou é `false`) e `GOOGLE_APPS_SCRIPT_URL` está configurada.
- **Funcionamento:**
  - Todas as leituras (`GET /api/numeros`) e gravações (`POST /api/reservas`) passam pelas Serverless Functions da Vercel.
  - A Vercel envia requisições `POST` em JSON para a URL `/exec` do Apps Script incluindo `APPS_SCRIPT_SECRET`.
  - O Apps Script valida `API_SECRET`, adquire `LockService` nas gravações para impedir reservas simultâneas no mesmo número, atualiza reservas expiradas e grava na aba `Reservas`.
- **Segurança:** a planilha continua privada na conta Google e a URL/segredo do Apps Script nunca chegam ao navegador.

### B) Modo Mock Local / Demonstração (`USE_LOCAL_MOCK=true`)
- **Quando atua:** somente quando a variável de ambiente `USE_LOCAL_MOCK=true` é ativada explicitamente.
- **Funcionamento:**
  - Em vez de chamar o Google Apps Script, `api/_lib/sheets.js` utiliza um array em memória (`mockRows`) para simular leitura, gravação, expiração de 2 horas e conflito `409`.
  - É o modo usado pelos testes automatizados em `tests/api.test.js` e útil para testar a interface localmente sem planilha conectada.
- **Importante:** os dados em `mockRows` se perdem quando a função serverless reinicia; **nunca** use `USE_LOCAL_MOCK=true` em produção.

### C) Modo Diagnóstico (`GET /api/health`)
- **Como usar:** abra `https://SEU-APP.vercel.app/api/health` no navegador.
- **O que verifica sem expor segredos nem dados de compradores:**
  - `modoMock`: informa se `USE_LOCAL_MOCK=true` está ativo.
  - `urlConfigurada`, `urlFormatoHttps`, `terminaEmExec`: valida o formato da `GOOGLE_APPS_SCRIPT_URL`.
  - `secretConfigurado`: indica se `APPS_SCRIPT_SECRET` está preenchida na Vercel.
  - `doGetOk`: testa se o Apps Script responde JSON em `GET` (detecta implantação fechada ou HTML de login).
  - `doPostOk`: executa uma leitura `getStatus` autenticada para confirmar que `APPS_SCRIPT_SECRET` bate com `API_SECRET` e que a planilha `Reservas` pode ser lida.

---

## 5. Fluxo do aplicativo (comprador e administrador)

1. **Passo 1 — Escolha dos números:** o comprador visualiza a grade (`01` a `1000`), usa paginação (`01–100` até `901–1000` ou `Todos`), filtro `Só disponíveis`, busca direta (`Ir para número`) ou seleção automática (`Selecionar aleatórios`). O resumo calcula `quantidade × R$ 25,00` em tempo real.
2. **Passo 2 — Dados do comprador:** informa **Nome completo** (obrigatório, mínimo 2 palavras) e **Telefone com DDD** (obrigatório, 10 ou 11 dígitos numéricos). Ao confirmar, o servidor verifica novamente a disponibilidade na planilha. Se outro comprador tiver acabado de reservar algum número escolhido, o sistema retorna erro `409`, informa exatamente quais números ficaram indisponíveis e atualiza a grade.
3. **Passo 3 — Pagamento Pix e WhatsApp:** a reserva já está gravada como `reservado` na planilha. A tela exibe exclusivamente nesta etapa a chave Pix (`08235916703`), o botão **Copiar chave Pix**, o beneficiário (`Marco Antonio Hygino Barcellos`), o cronômetro regressivo de **2 horas**, o lembrete obrigatório e o botão **Avisar o administrador pelo WhatsApp** (`https://wa.me/5527997317564?text=...`) com nome, contato, números ordenados, valor total, data/hora, `id_reserva` e *"Já fiz o Pix. Podem confirmar?"*.
4. **Confirmação manual:** o administrador confere o Pix no banco e muda `status` para `pago` na planilha.

---

## 6. Configuração passo a passo (Google Sheets + Apps Script + Vercel)

### Parte 1: Google Sheets e Apps Script
1. Acesse [Google Sheets](https://sheets.google.com) em uma conta Google pessoal (`@gmail.com`) e crie uma planilha (ex.: `Brick Rifa - Reservas`). Mantenha a planilha **privada**.
2. Abra **Extensões → Apps Script**.
3. Apague o conteúdo inicial e cole todo o código de [`google-apps-script/Code.gs`](./google-apps-script/Code.gs). Salve (`Ctrl+S` / `Cmd+S`).
4. No menu superior do editor, selecione **`setupSheet`** e clique em **Executar** (autorize as permissões solicitadas). Isso cria a aba `Reservas` formatada.
5. Em **Configurações do projeto** (engrenagem à esquerda) → **Propriedades de script**, adicione:
   - **Propriedade:** `API_SECRET`
   - **Valor:** uma senha forte à sua escolha (sem espaços nem aspas).
6. Clique em **Implantar → Nova implantação → Tipo: App da Web**:
   - **Executar como:** `Eu`
   - **Quem pode acessar:** **`Qualquer pessoa`** *(obrigatório; não escolha "Qualquer pessoa com Conta do Google")*
7. Clique em **Implantar** e copie a URL gerada terminada em `/exec`.

### Parte 2: Vercel
1. Suba o projeto para um repositório Git e importe na [Vercel](https://vercel.com).
2. Em **Settings → Environment Variables**, cadastre:
   - `GOOGLE_APPS_SCRIPT_URL`: URL `/exec` copiada no passo anterior.
   - `APPS_SCRIPT_SECRET`: exatamente o mesmo valor de `API_SECRET`.
3. Faça o **Deploy** (ou **Redeploy** caso tenha editado variáveis depois) e teste `https://SEU-APP.vercel.app/api/health`.

---

## 7. Solução de problemas

- **"o Apps Script retornou uma página HTML":**
  1. Confirme em **Implantar → Gerenciar implantações → Editar** que **Quem pode acessar** é **`Qualquer pessoa`** (contas Google Workspace corporativas/escolares costumam bloquear acesso anônimo — prefira `@gmail.com` pessoal).
  2. Se editou `Code.gs` após implantar, crie **Nova versão** em **Gerenciar implantações → Editar → Versão: Nova versão → Implantar**.
  3. Confira se `GOOGLE_APPS_SCRIPT_URL` termina com `/exec` (nunca `/dev`) e faça **Redeploy** na Vercel.
- **"Segredo de autenticação inválido.":**
  1. Confirme que `API_SECRET` (Propriedades de script do Apps Script) e `APPS_SCRIPT_SECRET` (Environment Variables da Vercel) têm exatamente o mesmo texto.
  2. Faça **Redeploy** na Vercel após salvar ou corrigir a variável.

---

## 8. Personalização centralizada e testes

- **Configuração centralizada:** edite apenas [`public/config/rifa.config.js`](./public/config/rifa.config.js) para ajustar preço (`valorPorNumero`), faixa (`numeroInicial` / `numeroFinal`), expiração (`expiracaoHoras`), limite por compra (`limitePorCompra`), chave Pix, beneficiário, WhatsApp, logotipo e textos (incluindo os textos do pop-up de comprovante).
- **Testes automatizados (executáveis via `jsc` no macOS ou Node.js):**
  - [`tests/domain.test.js`](./tests/domain.test.js): valida formatação `01..1000`, validação de formulário, expiração de 2 horas, sorteio aleatório, link WhatsApp e mensagem administrativa.
  - [`tests/api.test.js`](./tests/api.test.js): valida `GET /api/numeros`, `POST /api/reservas` (incluindo conflito `409`), `GET /api/reservas?id=...`, atualização `pago` e `GET /api/health` em modo mock.
  - [`tests/notifications-telegram.test.js`](./tests/notifications-telegram.test.js): valida envio automático ao Telegram/WhatsApp, fluxo completo do bot (`/pendentes`, selecionar reserva, marcar `PAGO`) e segurança do webhook.

---

## 9. Novidades da versão 2 (`brick-rifa2`) e testes locais

### O que foi adicionado
1. **Cabeçalho compacto com pontinhos (`public/index.html`, `public/styles.css`):**
   - Os indicadores das etapas `1, 2, 3` foram substituídos por três pontinhos discretos no cabeçalho, liberando mais espaço horizontal em telas mobile.
2. **Pix Copia e Cola automático (`public/js/domain.js`, `public/js/app.js`):**
   - Na Etapa 3, o sistema gera automaticamente o código **Pix Copia e Cola** (padrão BR Code EMV do Banco Central com CRC-16) contendo a chave Pix, beneficiário, `id_reserva` (como identificador alfanumérico) e o **valor total já preenchido**, além de manter a chave CPF como opção secundária.
3. **Notificação automática para Telegram e WhatsApp dos administradores (`api/_lib/notifications.js`):**
   - Configurados dois administradores em [`public/config/rifa.config.js`](./public/config/rifa.config.js):
     - **ADM 01 — Tiago Nobre:** WhatsApp `55 85 98539-8223` | Telegram `@tiag0w`
     - **ADM 02 — Marco Antonio Hygino Barcellos:** WhatsApp `55 27 99731-7564` | Telegram `@marcohygino`
   - Ao confirmar a reserva no Passo 2 (`POST /api/reservas`), o servidor envia automaticamente uma mensagem para ambos informando nome, contato, números selecionados, ID da reserva e o lembrete para alterar o status na planilha ou pelo bot do Telegram.
   - No **Telegram**, o bot autoriza ambos os usuários (`@tiag0w` e `@marcohygino`, além dos IDs em `TELEGRAM_ADMIN_CHAT_ID`) e envia os botões **`✅ Marcar como PAGO`** e **`❌ Cancelar`**. Envie `/start` para o bot com cada conta para ver e cadastrar os dois Chat IDs numéricos em `TELEGRAM_ADMIN_CHAT_ID`.
   - No **WhatsApp**, há suporte pronto para **CallMeBot** (`CALLMEBOT_TARGETS` / `CALLMEBOT_APIKEY_ADM1` e `CALLMEBOT_APIKEY_ADM2`), **Evolution API**, **Z-API**, **Meta WhatsApp Cloud API** ou **Webhook genérico** para os dois números (veja [`.env.example`](./.env.example)), de forma silenciosa no momento da confirmação. O botão de WhatsApp na tela de confirmação continua direcionando para o Marco (`27 99731-7564`).
   - **Como ativar o WhatsApp automático gratuito (CallMeBot):**
     1. Cada administrador envia a mensagem `I allow callmebot to send me messages` no WhatsApp para o número oficial do CallMeBot (`+34 644 51 95 23` ou o número indicado em [callmebot.com](https://www.callmebot.com/blog/free-api-whatsapp-messages/)).
     2. O CallMeBot responde com a `apikey` pessoal daquele número.
     3. Configure `WHATSAPP_PROVIDER=callmebot` e `CALLMEBOT_APIKEY_ADM1=...`, `CALLMEBOT_APIKEY_ADM2=...` no `.env.local` (local) e nas **Environment Variables** da Vercel (produção).
4. **Pop-up animado de comprovante (`public/index.html`, `public/styles.css`, `public/js/app.js`):**
   - Ao confirmar a reserva, uma janela pop-up animada aparece sobreposta à tela exibindo o ID, os números selecionados e o aviso para a pessoa tirar foto/print do comprovante antes de clicar em **OK**.
5. **Bot do Telegram para confirmar pagamentos (`api/_lib/telegram-bot.js`, `api/telegram.js`):**
   - Comandos `/pendentes` (lista reservas ativas com botões para selecionar), `/pagar <ID>`, `/cancelar <ID>` e `/ajuda`, além do botão direto na notificação.
   - Ao marcar como **PAGO**, o bot chama o Apps Script (`updateReservationStatus` no [`google-apps-script/Code.gs`](./google-apps-script/Code.gs)), altera a coluna `H` para `pago` e preenche `data_pagamento` (`I`), atualizando a página automaticamente (a grade consulta a cada 10s e a tela do Passo 3 verifica o status da reserva a cada 8s).

### Como testar localmente na sua máquina
1. Crie um arquivo `.env.local` baseado no [`.env.example`](./.env.example).
   - Para testar sem mexer na planilha de produção, use `USE_LOCAL_MOCK=true`.
   - Para testar o bot do Telegram localmente sem deploy, crie um bot de teste no `@BotFather`, preencha `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID` e defina `TELEGRAM_LOCAL_POLLING=true`.
2. Inicie o servidor local:
   ```bash
   python3 scripts/dev-server.py
   ```
   *(Ou `npm run dev` caso tenha Node.js instalado.)*
3. Acesse `http://localhost:3000` no navegador.

### Passo extra ao subir para produção (GitHub do `brick-rifa` + Vercel + Apps Script)
1. Atualize o código de [`google-apps-script/Code.gs`](./google-apps-script/Code.gs) no editor do Apps Script e publique uma **Nova versão** em **Implantar → Gerenciar implantações**.
2. Copie os arquivos validados de `brick-rifa2` para `brick-rifa` (sem copiar `.env.local`), faça `git add`, `git commit` e `git push origin main`.
3. Cadastre na Vercel (**Settings → Environment Variables**) as variáveis:
   - `GOOGLE_APPS_SCRIPT_URL`, `APPS_SCRIPT_SECRET` (e **não** defina `USE_LOCAL_MOCK=true`)
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`, `TELEGRAM_ADMIN_USERNAMES`, `TELEGRAM_WEBHOOK_SECRET` (*não defina `TELEGRAM_LOCAL_POLLING=true`*)
   - `WHATSAPP_PROVIDER`, `WHATSAPP_ADMIN_PHONES` e as chaves do provedor escolhido (ex.: `CALLMEBOT_APIKEY_ADM1` e `CALLMEBOT_APIKEY_ADM2`).
4. Faça **Redeploy** na Vercel e valide `https://SEU-APP.vercel.app/api/health` (`whatsappAutoConfigurado: true`, `telegramAtivo: true`, `doPostOk: true`).
5. Registre o webhook do Telegram apontando para a Vercel (incluindo explicitamente `allowed_updates` para receber mensagens **e** cliques nos botões):
   ```bash
   curl -X POST "https://api.telegram.org/botSEU_TOKEN/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{"url":"https://SEU-APP.vercel.app/api/telegram","secret_token":"SEU_TELEGRAM_WEBHOOK_SECRET","allowed_updates":["message","callback_query"]}'
   ```

# Brick Rifa — Rifa Solidária do Tijolo

Aplicativo web responsivo para rifa solidária de **01 a 1000**, com **Google Sheets** via **Google Apps Script** como banco de dados, pagamento via **Pix**, envio de comprovante/dados pelo **WhatsApp** e hospedagem gratuita na **Vercel**.

---

## Estrutura do projeto

- `public/index.html`, `public/styles.css`, `public/js/`: interface web responsiva (3 passos: Números → Dados → Pix/WhatsApp) e logotipo vetorial (`public/favicon.svg`).
- `public/config/rifa.config.js`: **configuração centralizada** (preço, faixa 1–1000, expiração de 2 horas, chave Pix, beneficiário, WhatsApp e textos).
- `api/numeros.js` e `api/reservas.js`: rotas serverless da Vercel que validam os dados, protegem as credenciais e conversam com o Google Apps Script sem expor a planilha ao navegador.
- `google-apps-script/Code.gs`: API do Google Apps Script com controle de concorrência (`LockService`), expiração de 2 horas e preenchimento automático de `data_pagamento`.

---

## Passo 1: Configurar a planilha no Google Sheets

1. Acesse [Google Sheets](https://sheets.google.com) e crie uma nova planilha (ex.: `Brick Rifa - Reservas`).
   - A planilha **não precisa ser pública** (mantenha privada na sua conta Google).
2. No menu da planilha, clique em **Extensões → Apps Script**.
3. Apague o código padrão e cole todo o conteúdo do arquivo [`google-apps-script/Code.gs`](./google-apps-script/Code.gs).
4. Salve o projeto (`Ctrl+S` / `Cmd+S`).
5. No editor do Apps Script, selecione a função **`setupSheet`** no menu superior e clique em **Executar** (autorize as permissões solicitadas). Isso criará a aba **`Reservas`** com todas as colunas formatadas:
   - `id_reserva`, `data_hora`, `nome`, `contato`, `numeros`, `quantidade`, `valor_total`, `status`, `data_pagamento`.
6. Crie o segredo da API no Apps Script:
   - No menu lateral esquerdo do Apps Script, clique em **Configurações do projeto** (ícone de engrenagem).
   - Em **Propriedades de script**, clique em **Adicionar propriedade de script**:
     - **Propriedade:** `API_SECRET`
     - **Valor:** escolha uma senha forte (ex.: `brick-rifa-2026-segredo`) e salve.
7. Publique como Aplicativo da Web:
   - Clique em **Implantar → Nova implantação**.
   - Tipo: **App da Web**.
   - **Executar como:** `Eu` (sua conta Google).
   - **Quem pode acessar:** `Qualquer pessoa` *(necessário para que o servidor da Vercel consiga chamar o Apps Script; os dados continuam protegidos pelo `API_SECRET` e a planilha continua privada)*.
   - Clique em **Implantar** e copie a **URL do app da Web** (termina em `/exec`).

---

## Passo 2: Publicar gratuitamente na Vercel

1. Suba esta pasta para um repositório no GitHub (ou use `vercel` CLI).
2. No painel da [Vercel](https://vercel.com), clique em **Add New → Project** e importe o repositório.
3. Em **Environment Variables**, adicione:
   - `GOOGLE_APPS_SCRIPT_URL` = a URL `/exec` copiada no Passo 1.
   - `APPS_SCRIPT_SECRET` = o mesmo valor definido em `API_SECRET` no Passo 1.
4. Clique em **Deploy**. Ao finalizar, a Vercel gera o link compartilhável (ex.: `https://brick-rifa.vercel.app`).

> **Nota sobre testes locais sem planilha:** para testar a interface localmente com dados em memória, defina `USE_LOCAL_MOCK=true` apenas em ambiente de desenvolvimento (nunca em produção).

---

### Solução de problemas: "o Apps Script retornou uma página HTML"

Se aparecer erro de HTML ao acessar a planilha, abra `https://seu-app.vercel.app/api/health` para ver o diagnóstico exato e confira os 4 pontos abaixo:

1. **Acesso na implantação do Apps Script:** em **Implantar → Gerenciar implantações → Editar**, o campo **Quem pode acessar** precisa estar exatamente como **`Qualquer pessoa`** (não use *"Qualquer pessoa com Conta do Google"* nem *"Apenas eu"*). Se você usa conta Google Workspace corporativa/escolar que bloqueia acesso anônimo, crie a planilha em uma conta `@gmail.com` pessoal.
2. **Nova versão publicada:** sempre que editar o `Code.gs`, é obrigatório ir em **Implantar → Gerenciar implantações → Editar (lápis) → Versão: Nova versão → Implantar**. Apenas salvar com `Ctrl+S` não atualiza a URL `/exec`.
3. **Permissões autorizadas:** execute a função `setupSheet` pelo menos uma vez no editor do Apps Script e aceite as permissões da sua conta Google.
4. **URL `/exec` e Redeploy na Vercel:** confira se `GOOGLE_APPS_SCRIPT_URL` termina com `/exec` (nunca `/dev`) e se você clicou em **Redeploy** na Vercel após salvar ou alterar as variáveis de ambiente.

---

## Passo 3: Como confirmar pagamentos na planilha

1. Quando o comprador finaliza a reserva, uma linha aparece na aba `Reservas` com `status = reservado`.
2. Após receber o aviso pelo WhatsApp e conferir o Pix no seu banco, abra a planilha e altere a coluna **`status`** daquela reserva para **`pago`**.
3. O script preenche a coluna **`data_pagamento`** automaticamente (ou você pode preenchê-la manualmente) e o app passa a exibir os números como **vendidos**.
4. Reservas com `status = reservado` há mais de **2 horas** expiram automaticamente e os números voltam a ficar disponíveis.

---

## Personalização centralizada

Para alterar valor por número, faixa, tempo de expiração, chave Pix, beneficiário, WhatsApp ou textos das telas, edite apenas o arquivo:

- [`public/config/rifa.config.js`](./public/config/rifa.config.js)

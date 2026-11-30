# Sistema de Solicitação de Amostras – Start

O sistema tem duas telas:

- **`/`**: tela do técnico, para celular ou notebook. O técnico entra com o código e um PIN de 4 números, faz o pedido (clientes, itens e data do teste) e acompanha cada etapa.
- **`/painel.html`**: painel da equipe e da diretoria. Spini e Neidson aprovam ou recusam. A equipe assume o envio, informa o nº do orçamento no Sankhya, marca como separado, informa a NF e conclui. Tudo fica registrado no histórico: quem fez e quando.

Tudo roda no **Cloudflare Pages + D1** (plano gratuito). Não precisa instalar nada no computador: dá para fazer tudo pelo navegador (GitHub e painel da Cloudflare).

---

## Como publicar (só pelo navegador)

### 1. Subir os arquivos no GitHub
1. No GitHub da empresa, clique em **New repository**. Nome sugerido: `amostras-start`, **Private**.
2. Dentro do repositório, clique em **Add file → Upload files** e arraste **o conteúdo** desta pasta (as pastas `public`, `functions`, o arquivo `schema.sql` e este README).
   - Confira que a pasta `functions/api/` contém o arquivo `[[path]].js`, com os colchetes no nome.
3. Clique em **Commit changes**.

### 2. Criar o banco de dados (D1)
1. No painel da Cloudflare, vá em **Storage & Databases → D1 → Create database**. Nome: `amostras`.
2. Abra o banco e vá na aba **Console**. Cole todo o conteúdo do arquivo `schema.sql` e clique em **Execute**.

### 3. Criar o site (Pages)
1. Vá em **Workers & Pages → Create → Pages → Connect to Git** e escolha o repositório `amostras-start`.
2. Configuração de build:
   - Framework preset: **None**
   - Build command: *(deixe vazio)*
   - Build output directory: **`public`**
3. Clique em **Save and Deploy**.

### 4. Ligar o banco e a chave secreta
No projeto do Pages, vá em **Settings**:
1. **Bindings → Add → D1 database**. Nome da variável: **`DB`**. Banco: `amostras`.
2. **Variables and Secrets → Add**. Tipo **Secret**, nome **`AUTH_SECRET`** e, como valor, uma frase longa e aleatória (ex.: `start-amostras-2026-xK9pQ...`). Essa chave assina os logins: se ela mudar, todo mundo precisa entrar de novo.
3. Vá em **Deployments → … → Retry deployment** para as configurações valerem.

### 5. Primeiro acesso
1. Abra `https://SEU-SITE.pages.dev/painel.html`. Na primeira vez, aparece a tela **Configuração inicial**: crie o seu usuário administrador.
2. Na aba **Usuários**, crie a equipe (José Nelson, Helena, Fabiana etc.) como **Equipe**, e o Spini e o Neidson como **Diretor**, escolhendo o nome de cada um.
3. Na aba **Técnicos**, clique em **Importar lista de técnicos** e cole as colunas da planilha nesta ordem:
   `Código · Nome · GM · Quem aprova (Spini/Neidson) · Telefone`
   O sistema gera um PIN para cada técnico. Use **Copiar mensagem** para mandar o acesso pelo WhatsApp.

> Se a coluna "Quem aprova" ficar vazia, o Spini e o Neidson podem aprovar. Se estiver preenchida, só aquele diretor aprova.

---

## Fluxo de status
`Aguardando aprovação → Aprovado → Em lançamento (alguém assumiu) → Lançado no Sankhya (nº orçamento) → Separado → Faturado (nº NF) → Enviado/concluído`
Também existem os status Recusado (com motivo, que o técnico vê) e Cancelado. O técnico só cancela antes da aprovação.

## Recursos úteis
- **Lançar para técnico** (painel): quando o pedido ainda chegar pelo WhatsApp, a equipe cadastra no site em nome do técnico.
- **Copiar texto p/ WhatsApp** e **Copiar códigos e quantidades**: facilitam postar no grupo "Amostras sala" e lançar no Sankhya.
- **Exportar planilha**: CSV com todas as solicitações, uma linha por item, que abre no Excel.
- **Repetir este pedido** (técnico): copia um pedido antigo e só pede as datas novas.
- O rascunho do técnico fica salvo no celular até ele enviar.
- Depois de 5 erros de PIN ou senha, o login fica bloqueado por 15 minutos. **Novo PIN** libera na hora.

## Visual e arquivos de apoio
- Visual no estilo "Lumora" (fonte Onest, cartões escuros, pílulas) com as cores da Start: azul-noite, azul e amarelo.
- **Tela de abertura** com o logo Start e contador 000 → 100. Ela aparece uma vez por sessão do navegador, para não atrasar quem já está usando.
- **Ícone da aba**: `public/img/favicon.png`. **Logo**: `public/img/logo-start.png`. Para trocar pelo arquivo oficial, substitua os dois mantendo o mesmo nome.
- `public/data/tecnicos_spini.json`: os 30 técnicos da planilha *Monitorados – Spini* e a carteira de clientes de cada um (código + razão social). Ele serve para:
  - mostrar na aba **Técnicos** quem ainda não tem código: é só digitar o código e clicar na seta que o técnico é ativado e o PIN é gerado;
  - preencher sozinho o nome do cliente quando o técnico digita o código, e vice-versa.

## Atualizar a lista de produtos
Os produtos ficam em `public/data/produtos.json`, extraídos dos catálogos Profissional, Pós-obra, Qualifood, Qualimilk e Indy Studio/Indy Cryl, com a descrição oficial do Sankhya. Para trocar, edite o arquivo no GitHub (o lápis ✏️) e faça commit: o site atualiza sozinho em cerca de 1 minuto.
Formato de cada item: `{"c":CÓDIGO,"d":"DESCRIÇÃO","l":["Linha"],"e":{"tipo":"multi","n":4,"vol":"5L"}}`.

## Estrutura
```
public/            telas (HTML, CSS, JS) e lista de produtos
functions/api/     API (Cloudflare Pages Functions)
schema.sql         criação das tabelas do banco D1
```

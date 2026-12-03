# Sistema de Solicitação de Amostras – Start

O sistema tem duas telas:

- **`/`**: tela do técnico, para celular ou notebook. O técnico escolhe o nome dele numa lista e digita a senha de 4 números definida pela equipe, faz o pedido (clientes, itens e data do teste) e acompanha cada etapa.
- **`/painel.html`**: painel da equipe Institucional e do acesso **Visão Geral** (Spini e Neidson, só acompanhamento: comentam e travam). A equipe aprova ou recusa depois de ver a resposta do diretor no grupo de WhatsApp. A equipe assume o envio, informa o nº do orçamento no Sankhya, marca como separado, informa a NF e conclui. Tudo fica registrado no histórico: quem fez e quando.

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
2. Na aba **Usuários**, crie a equipe (José Nelson, Helena, Fabiana etc.) como **Equipe** e **um** login com o cargo **Visão Geral** (a mesma senha para o Spini e o Neidson; ao entrar, eles escolhem quem está acessando).
3. Na aba **Técnicos**, os 30 técnicos da planilha aparecem embaixo. Digite a senha de 4 números de cada um e clique na seta: o nome passa a aparecer na lista da tela de login. Também dá para colar uma planilha em **Importar lista**, nesta ordem:
   `Nome · Senha · Cód. Sankhya · GM · Telefone` (só o nome é obrigatório)
   O código Sankhya é opcional. Quando chegar, preencha em **Editar** ou cole a lista em **Importar lista**; os pedidos já feitos recebem o código automaticamente.

> A Visão Geral só acompanha: comenta e trava o andamento (o técnico não vê). A equipe também pode entrar no modo Visão Geral pelo menu do nome.

---

## Separação para o Sankhya (CX x Folder)
Ao abrir um pedido no painel, a parte **Separação para o Sankhya** (só a equipe Institucional vê) divide os itens. Os códigos que vão no Sankhya aparecem como botões: **clique no código para copiar só ele**.
- **Parceiro**: o código do técnico ou da pessoa que pediu (amostras, camisetas, EPI's, banners, adesivos). Em **peças** é o **código do cliente** (bonificação FOB, com a verba e o saldo flex do cliente), uma linha por cliente.
- **CX**: itens pedidos em **caixa fechada**, produtos com **CX/CAIXA** no nome e **todo item de 10L ou mais**. No Sankhya vão o parceiro e o **código de cada item** (copiáveis).
- **Retira na empresa**: quem está marcado assim busca os itens na empresa. O pedido não mostra PLT nem etiqueta.
- **Folder**: itens **avulsos**, separados e montados na sala. No Sankhya vão o parceiro, o **código do PLT** (copiável) e a quantidade de caixas. O site conta as bombonas de 5L (4 por caixa) e sugere o número de caixas; a equipe pode corrigir e salvar.
  - **Imprimir etiqueta**: o papel da caixa (COD PARCEIRO, NOME DO PARCEIRO, CÓD PALETE, NOME PALETE, QNTD VOL, CIDADE e RAMAL 6191), com uma folha por caixa.

O cadastro de cada técnico ou GM (**Técnicos → Editar**) guarda código Sankhya, papel (Técnico/GM), cidade, região, PLT e fechamento de carga. A planilha de códigos PLT da equipe Spini já está no site: em **Técnicos**, clique em **Carregar cadastro da planilha**.

## Fluxo de status
Cada parte (CX e Folder) tem a sua barra: `Pedido → Lançado/Separado → Aprovado → Confirmado no sistema → Aguardando carregamento → Entregue`.
A equipe lança a parte CX no Sankhya, manda o espelho no grupo de WhatsApp e marca a CX como lançada; quando o diretor responde, a equipe aprova ou recusa no site. Adesivos passam antes pela arte (modelo aprovado pelo diretor no WhatsApp, orçamento da gráfica e produção), sempre marcados pela equipe. Também existem os status Recusado (com motivo, que o técnico vê) e Cancelado.

## Recursos úteis
- **Lançar para técnico** (painel): quando o pedido ainda chegar pelo WhatsApp, a equipe cadastra no site em nome do técnico.
- **Exportar planilha**: CSV com todas as solicitações, uma linha por item, que abre no Excel.
- **Repetir este pedido** (técnico): copia um pedido antigo e só pede as datas novas.
- O rascunho do técnico fica salvo no celular até ele enviar.
- Depois de 5 erros de senha, o login fica bloqueado por 15 minutos. Definir uma nova senha em **Senha** libera na hora.
- Ao atualizar para esta versão, a API ajusta o banco sozinha (código do técnico passa a ser opcional), sem perder dados.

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

## Tipos de pedido

Ao tocar em **Nova solicitação**, o técnico escolhe o tipo. Cada pedido é de um tipo só; ao enviar, o botão **Fazer outro pedido** começa o próximo.

| Tipo | Cliente | Campos | Itens |
|---|---|---|---|
| **Amostras** | sim | finalidade, data do teste, motivo | catálogo de produtos (`public/data/produtos.json`); nome sem informação de caixa, Unidade/Caixa no botão; 10L ou mais só Unidade |
| **Peças** | sim | data da instalação/troca, motivo | catálogo de peças por fornecedor: Dover, Lepono, EMEC, NTI, SEKO e TRON (`public/data/pecas.json`) |
| **Banners e adesivos** | sim | para quando, motivo | banner (descrição livre) e adesivo (texto que vai escrito + onde colar) |
| **EPI's e camisetas** | não (uso do técnico) | — | camiseta polo Start/Qualifood azul P 34359, M 24646, G 24647, XG 24648; EPI com descrição livre |

O motivo é obrigatório nos pedidos com cliente. Todos passam pela aprovação (a equipe marca, conforme a resposta do diretor no WhatsApp). Na separação, o bloco **CIF · Envio direto** mostra separado o que é **caixa fechada** e o que é **bombona de 10L ou mais**; peças, banners, adesivos, EPI's e camisetas vão no **folder**.

## Andamento do pedido (desde dez/2026)

Cada pedido pode ter duas partes, **CIF** (caixas fechadas e bombonas de 10L ou mais) e **Folder** (itens avulsos). Cada parte segue as etapas abaixo, separadamente:

**Pedido → Lançado/Separado → Aprovado → Confirmado no sistema → Aguardando carregamento → Entregue**

- **Lançado/Separado (equipe):** na parte CX, a equipe lança no Sankhya, manda o espelho no WhatsApp para o diretor e marca como lançada. A parte Folder é marcada como separada.
- **Aprovado (equipe):** uma aprovação só para o pedido inteiro, marcada pela equipe depois da resposta do diretor no grupo de WhatsApp. Pedido **travado** pela Visão Geral não avança até destravar.
- **Confirmado no sistema** e **Aguardando carregamento:** a equipe avança cada parte.
- **Entregue (técnico):** o técnico confirma o recebimento de cada parte e informa se faltou algo ou veio algo errado (erro da equipe).

O técnico não vê o espelho nem os comentários e travas da Visão Geral. Depois da entrega de amostras, ele conta como foi o teste (nota de 1 a 5, aprovado ou não e comentário).

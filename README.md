# Solicitações – Start Química

Site da equipe Institucional para pedidos de amostras, peças, banners/adesivos e EPI's/camisetas, adiantamentos de viagem (Onfly) dos técnicos e o estoque da Sala.

- **`/`**: área do técnico e do GM (celular ou notebook). Faz pedidos, acompanha cada etapa e pede o adiantamento da semana com a rota.
- **`/painel.html`**: painel da equipe Institucional, dos supervisores e da **diretoria** (Spini e Neidson). A diretoria aprova ou recusa; a equipe lança no Sankhya, separa e acompanha.

Tudo roda no **Cloudflare Pages + D1** (plano gratuito), com o código no GitHub da empresa.

---

## Endereços e ambientes

| | Site oficial | Teste |
|---|---|---|
| Branch no GitHub (`institucional-Start/solicitacoes`) | `main` | `update` |
| Endereço | https://solicitacoes-1rt.pages.dev | https://update.solicitacoes-1rt.pages.dev |
| Banco D1 | `amostras` | `solicitacoes-teste` |

- O que entra na branch, o Cloudflare publica sozinho em 1 a 2 minutos.
- Teste sempre primeiro na `update`. O banco do teste é separado: nada que se faz lá aparece no site oficial.
- Sistemas ligados: **Painel.Start** (app do celular, https://painel-start.institucional-a91.workers.dev), **Monitorados** (https://monitorados.institucional-a91.workers.dev) e **Relatório semanal** (`consultaSemana`).

## Como atualizar (automação `enviar`)

1. Coloque o zip com nome começando por **`SOLICITACOES_`** (ex.: `SOLICITACOES_v24_readme.zip`) e rode o **`enviar.bat`**.
2. Ele confere nome e conteúdo nos 4 repositórios e só envia se os dois concordarem. Se o zip tentar trocar o título de uma página, pede para digitar `TROCAR`.
3. Para as Solicitações ele pergunta:
   - **1**: só o teste (branch `update`);
   - **2**: o site oficial (`main`) e também o teste, para os dois ficarem iguais.
4. O token do GitHub fica só no `config.json` do computador. Nunca vai para o repositório nem para o chat.

Também dá para atualizar pelo navegador: no GitHub, **Add file → Upload files** na branch certa, mantendo as pastas (`public/...`, `functions/api/[[path]].js`).

## Configuração no Cloudflare (projeto `solicitacoes`)

Em **Settings → Variables and Secrets**, nos dois ambientes (**Production** e **Preview**):

| Nome | Tipo | Para quê |
|---|---|---|
| `AUTH_SECRET` | Secret | assina os logins (se mudar, todos entram de novo) |
| `RESEND_API_KEY` | Secret | e-mails de aviso para institucional@startquimica.com.br (Resend) |
| `ORS_KEY` | Secret | chave da HeiGIT (openrouteservice) para calcular a rota do adiantamento |
| `EMAIL_DE` / `EMAIL_PARA` | Texto (opcional) | trocam o remetente e o destinatário dos e-mails |

Em **Bindings**: `DB` (D1 `amostras` em Production e `solicitacoes-teste` em Preview) e, se existir, `MONITORADOS` (ligação com o Worker do Monitorados).

Depois de mudar qualquer variável: **Deployments → … → Retry deployment**.

> Senhas e chaves só ficam como *Secret* no Cloudflare. Nunca no código, no GitHub ou em arquivos que circulam. A lista de clientes (`clientes_2026.json`) também não vai para o GitHub.

## Banco de dados
- `schema.sql` cria as tabelas num banco novo. Nas atualizações, a própria API ajusta o banco sozinha ao iniciar (sem perder dados).
- `migrations/` guarda os ajustes já aplicados, como referência.
- As chaves das notificações (VAPID) são geradas pelo site na primeira vez e ficam no banco.
- **Espaço**: no plano grátis do Cloudflare cada banco D1 tem até 500 MB (5 GB somando todos os bancos da conta). O que mais pesa são os PDFs de espelho e modelo, guardados dentro do banco. O tamanho aparece em **Administração > Banco de dados** (ou no Cloudflare: Storage & Databases > D1 > `amostras`).
- **Limpeza dos PDFs**: uma vez por dia o site apaga o arquivo PDF (espelho e modelo) dos pedidos encerrados (entregues, recusados ou cancelados) há mais de 12 dias. O pedido fica inteiro (itens, datas, histórico e os números lidos do espelho); no lugar do botão "Ver" aparece "PDF removido em dd/mm". Liga e desliga em **Administração > Banco de dados**, onde também dá para limpar na hora.

- **Backup**: em **Administração > Banco de dados > Baixar backup** sai um Excel com uma aba por tabela (pedidos, itens, histórico, técnicos, usuários, adiantamentos, estoque, clientes). Não leva senhas, chaves nem o arquivo dos PDFs. Sugestão: baixar toda semana e guardar num lugar seguro.

## Administração (só administradores)
O menu de cima do administrador tem Solicitações, Lançar para técnico, Estoque da Sala, Adiantamentos, Histórico e **Administração**. Minha senha e Sair ficam no menu do nome (canto direito). A equipe continua com Técnicos e Exportar no menu de cima.
Abas da Administração: **Técnicos e GMs**, **Usuários**, **Logins do app** (quem entra pelo Painel Start, o último login e quem está sem usuário de login; o número amarelo no menu conta esses), **Avisos** (e-mail, notificações, pedido repetido e brinde), **Planilhas e relatórios** (planilha de todos os pedidos e o PDF semanal dos adiantamentos, com a logo da Start), **Base de clientes** e **Banco de dados**.

## Logins
- **Técnico/GM**: usuário e senha (os mesmos do Monitorados). Depois de 5 erros, o login trava por 15 minutos.
- **Equipe e supervisores**: login próprio do painel. Supervisores dos técnicos aprovam os adiantamentos.
- **Diretoria**: `neidson` ou `spini` com a senha do Monitorados, no mesmo formulário da equipe (site e app). Cada diretor entra com o próprio login; a antiga senha única da diretoria foi desativada.
- **App Painel.Start**: um login só para os 3 sistemas. Tocar em **Sair** dentro das Solicitações tira a pessoa do app e dos 3 sistemas e volta ao Painel deslogado.
- No cadastro do técnico, o campo **Usuário de login do app** liga as contas. Com Monitorados: o mesmo usuário do Monitorados. Sem Monitorados: crie um usuário (ex.: nome.sobrenome); o técnico entra no app com ele e a senha das Solicitações, e o app abre só as Solicitações.

## Adiantamento da semana (Onfly) e rota
- **Aprovação**: assim que o técnico envia, o pedido fica **Aguardando aprovação** e o supervisor (Wesley) e o Neidson recebem aviso no celular na hora. Quem ver primeiro decide: aprovar, aprovar com ajuste (com motivo), devolver para corrigir ou recusar. Não existe mais a etapa "com o supervisor" / "com o Neidson". O adiantamento do próprio supervisor só o Neidson decide. Complementos continuam só com o Neidson.
- **Equipe aprovando amostra no lugar da diretoria (situação especial)**: no pedido que está aguardando aprovação, a equipe vê um quadro claro "Situação especial: a diretoria não pode responder?" com Recusar e Aprovar no lugar da diretoria. O motivo é obrigatório, fica no histórico e no campo Aprovação ("Nome (equipe, no lugar da diretoria)"), e o diretor do técnico recebe um aviso no celular (tipo de aviso que o administrador pode desligar). No adesivo, o quadro aparece na aprovação do modelo com "Pedir ajuste" e "Aprovar modelo no lugar da diretoria" (mesmas regras: motivo obrigatório, registro e aviso ao diretor); a equipe não recusa o adesivo inteiro.
- **Tela de Adiantamentos (Wesley e Neidson)**: no topo fica o bloco **Pendentes de aprovação**, com um cartão por pedido e os botões Aprovar, Ajustar, Devolver e Recusar (e "Aprovar todos"). Embaixo fica o acompanhamento da semana. O botão **Baixar planilha da semana** fica ao lado da semana (saiu da tela inicial do Neidson).
- **Gerar espelho (Sankhya) e site de Pedidos** (feito pelo Luis): no pedido, a equipe clica em "Gerar espelho (Sankhya)"; a ponte do computador (`automacao_sankhya`, `http://localhost:8765`) puxa os dados do Sankhya e anexa o espelho (a parte CX vai para a aprovação da diretoria, como ao anexar o PDF). Anexar o PDF à mão continua em "Anexar um PDF à mão". "Ajustar itens" abre o pedido no site de Pedidos (`equipeinstitucional.pages.dev`), onde a equipe aprova a prévia e lança no Sankhya. O robô de acompanhamento (a cada 30 min) marca "Confirmado" e "Aguardando carregamento" e anexa a nota fiscal dos pedidos lançados pelo site de Pedidos; a equipe continua podendo avançar à mão.
- **Busca de produtos e peças** (técnico): acha por começo de palavra, abreviação (HIG), sinônimo (cloro/hipoclorito) e erro de digitação.
- **Nota fiscal e Nro. Único do Sankhya** (feito pelo colega da equipe): `POST /api/solicitacoes/:id/nota_fiscal` (PDF da DANFE; cabeçalhos `x-nome` e `x-nf`) anexa a nota, preenche o nº da NF, registra no histórico e avisa o técnico; a mesma nota não entra duas vezes. `POST /api/solicitacoes/:id/sankhya` (`{nunotas: [...]}`) guarda o Nro. Único no nº do orçamento. A nota aparece no pedido para a equipe e para o técnico. Isso não muda as etapas do pedido: a barra continua andando pela equipe.
- **Planilha da semana**: tem a logo da Start no topo (arquivo `public/img/logo-planilha.png`), o título com a semana (segunda a sexta), quando foi gerada e uma linha de resumo (aprovados e valor, aguardando, falta responder, não vão precisar). A coluna de GMs saiu. A situação vem colorida e o cabeçalho e o nome do técnico ficam fixos ao rolar.
- **Combustível arredondado**: o "Combustível sugerido" mostra o valor exato da conta; o "Valor que vou pedir" já vem preenchido arredondado para cima, em real inteiro (ex.: R$ 973,44 → R$ 974,00). Se o técnico digitar outro valor à mão, fica como ele digitou.
- O técnico informa as cidades da semana. A **partida** vem da cidade do cadastro; se ele estiver em outra cidade, troca só para aquela semana.
- A rota é calculada por cidade (HeiGIT/openrouteservice: `api.heigit.org`, até 2000 rotas por dia no plano grátis) e aparece no mapa.
- O site sugere a **melhor ordem**. O técnico pode mudar a ordem (por urgência, por exemplo), mas precisa contar o motivo. O supervisor e o Neidson veem a marca **"rota alterada"** e a rota sugerida.
- **Preço do litro** é obrigatório para calcular a rota.
- **Combustível sugerido** = km ÷ 9 km/L × preço do litro + 15% de margem. Aparece travado (só o resultado do cálculo). Embaixo, em **Valor que vou pedir**, o técnico coloca o que quiser (o sugerido, mais ou menos), sem precisar justificar. Sem a rota calculada, ele precisa explicar como chegou no valor.
- Aviso na tela: deixar o tanque cheio toda sexta-feira.

- **Planilha da semana (Excel)**: um técnico por linha, com os GMs dele, situação, cidades, valores pedidos e aprovados. Quem ainda não pediu vem primeiro. Baixa pelo botão **Baixar planilha da semana** em Adiantamentos, pelo atalho na tela inicial do Neidson e pela notificação de quarta às 17h (abre o botão de baixar).
- **Usuário de login do app**: preenchido uma vez para todos os técnicos com o mesmo usuário do Monitorados (ex.: `charliton.gomes`). Só o usuário fica no site; a senha continua sendo a do Monitorados. GMs não precisam (entram pelas Solicitações).
- **GMs de cada técnico**: ficam no campo GM do cadastro do técnico (ex.: `AGUIMAR SANT (5099); MARCELO CELESTINO (8726)`). Foram carregados uma vez da planilha de referência da equipe Spini (nov/2026); depois disso a equipe muda pelo cadastro.

## Estoque da Sala
- Itens entram por lote e são reservados quando o pedido é aprovado. Recusa ou cancelamento libera; o carregamento do Folder dá baixa.
- No computador, os nomes das colunas ficam presos no topo ao rolar a lista.
- **Excluir item** (equipe/admin): na janela de editar item, para itens cadastrados errado. Apaga o item e o histórico dele; não deixa se o item estiver reservado para um pedido em andamento.
- **Ajuste em lote** (equipe/admin): retirada ou contagem de vários itens de uma vez, com um motivo só. Se um item der erro, nada é gravado.

## GM lança para técnico
O GM pode fazer o pedido no código de qualquer técnico ativo ("Para quem é o pedido?"). O pedido aparece na lista do técnico com **"Lançado por GM Fulano"** e segue a mesma aprovação.

## Avisos por e-mail
Vão para institucional@startquimica.com.br (Resend): nova solicitação (técnico, quem lançou, cliente, itens em tabela, observação), aprovado, recusado, ajuste no modelo do adesivo, espelho contestado e entrega com problema. O admin liga ou desliga em **Administração > Avisos** e pode mandar um e-mail de teste.
- O remetente é `onboarding@resend.dev`. Por isso o Gmail pode esconder a logo até clicar em **"Mostrar imagens"**.
- As notificações no celular estão prontas no código, mas em espera.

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
A equipe lança a parte CX no Sankhya e anexa o PDF do espelho: ao anexar, a CX fica lançada e o pedido vai para a diretoria, que vê o resumo lido do PDF e as diferenças com o pedido antes de aprovar. Adesivos passam antes pela arte (modelo aprovado pela diretoria, orçamento da gráfica e produção).

## Recursos úteis
- **Lançar para técnico** (painel): quando o pedido ainda chegar pelo WhatsApp, a equipe cadastra no site em nome do técnico.
- **Baixar planilha de todos os pedidos** (equipe e diretoria): botão na tela inicial, acima da lista de pedidos, e no menu **Exportar**. Planilha Excel (.xlsx) com uma linha por produto: cabeçalho fixo com filtro, datas no formato brasileiro e as linhas de cada pedido com o mesmo fundo.
- **Repetir este pedido** (técnico): copia um pedido antigo e só pede as datas novas.
- O rascunho do técnico fica salvo no celular até ele enviar.

## Atualizar a lista de produtos
Os produtos ficam em `public/data/produtos.json`, com a descrição oficial do Sankhya. Eles vêm dos catálogos Profissional, Pós-obra, Qualifood, Qualimilk, Indy Studio/Indy Cryl e Automotivo (Car Fragrance).
- Para trocar, edite o arquivo na branch `update`, teste e depois mande para a `main`.
- Formato de cada item: `{"c":CÓDIGO,"d":"DESCRIÇÃO","l":["Linha"],"e":{"tipo":"multi","n":4,"vol":"5L"}}`.

## Estrutura
```
public/            telas (index.html, painel.html), js, css, imagens e listas (data/)
functions/api/     API ([[path]].js – Cloudflare Pages Functions)
lib/               leitura do espelho (PDF) e carteiras de clientes
migrations/        ajustes de banco já aplicados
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

O motivo é obrigatório nos pedidos com cliente. Todos passam pela aprovação da diretoria. Na separação, o bloco **CIF · Envio direto** mostra separado o que é **caixa fechada** e o que é **bombona de 10L ou mais**; peças, banners, adesivos, EPI's e camisetas vão no **folder**.

## Andamento do pedido (desde dez/2026)

Cada pedido pode ter duas partes, **CIF** (caixas fechadas e bombonas de 10L ou mais) e **Folder** (itens avulsos). Cada parte segue as etapas abaixo, separadamente:

**Pedido → Lançado/Separado → Aprovado → Confirmado no sistema → Aguardando carregamento → Entregue**

- **Lançado/Separado (equipe):** na parte CX, a equipe anexa o espelho do orçamento (ao anexar, fica lançada). A parte Folder é marcada como separada.
- **Aprovado (diretoria):** uma aprovação só para o pedido inteiro, feita pelo Spini ou pelo Neidson no site. O Spini pode pedir o espelho impresso na mesa.
- **Confirmado no sistema** e **Aguardando carregamento:** a equipe avança cada parte.
- **Entregue (técnico):** o técnico confirma o recebimento de cada parte e informa se faltou algo ou veio algo errado (erro da equipe).

O técnico vê o espelho do próprio pedido e pode contestar até a aprovação; não vê os comentários da diretoria. Depois da entrega de amostras, ele conta como foi o teste (nota de 1 a 5, aprovado ou não e comentário).

**Itens no celular:** quando a tela é estreita (menos de 460px no quadro, só no celular), a lista de itens do pedido e o resumo do espelho viram cartões: nome inteiro à esquerda, quantidade ou valor à direita, código numa linha cinza embaixo e o Total do orçamento sempre visível. No computador a tabela continua igual.

**Itens fora do espelho:** quando o técnico pede itens que não entram no espelho do Sankhya (sem código, ou que saem da sala pelo Folder), o resumo do espelho mostra um quadro amarelo "+ N itens do pedido não estão neste espelho" com a lista, o aviso verde passa a dizer "Os itens deste espelho conferem…" e a barra de aprovação avisa "+ N itens fora do espelho (Folder)". Assim a diretoria não acha que o pedido é só o que está no espelho.

**Férias e atestado com período (adiantamento):** em "Não vou precisar" (técnico) e no botão Férias/atestado (equipe), ao escolher Férias ou Atestado dá para informar De/Até (máx. 45 dias). O site marca "não vai precisar" em todas as semanas inteiras (segunda a sexta) do período, a partir da semana atual; a semana em que o técnico trabalha algum dia ele pede normalmente. Semana que já tem pedido conferido/aprovado não é mexida. Em branco, marca só a semana atual, como antes.

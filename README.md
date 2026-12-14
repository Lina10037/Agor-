# Agorê — onde o grêmio acontece

Sistema de gestão para **grêmios estudantis**: cada escola tem seu espaço isolado, cada cargo tem sua sala privada (chat, arquivos, tarefas e banco de dados próprio) e o grêmio controla almoxarifado, requisições, compras com aprovação, caixa, PDV, doações e chave Pix.

Funciona no navegador (celular e computador) e como **APK Android**. O banco é o **Supabase** (plano gratuito). O login usa **usuário e senha, sem e-mail**.

> Esta versão é a **área do grêmio** (com login). O portal aberto para os alunos fica para a próxima fase.

---

## O que tem no sistema

| Módulo | O que faz |
| --- | --- |
| **Salas** | Uma sala privada por setor (Presidência, Secretaria, Tesouraria e as 6 diretorias), Sala Geral e salas temporárias de evento. Cada sala tem **chat em tempo real**, **arquivos** (podem ficar privados com você até transferir para outro setor ou colega), **quadro de tarefas** e **banco de dados próprio do setor** (ofícios, agenda de posts, coleta de recicláveis, pautas com a direção…). |
| **Requisições** | Pedido de **material** (sai do almoxarifado) e de **compra** com aprovação em etapas: Presidência → Financeiro → ADM da escola (se passar do limite) → Tesouraria registra a compra com a nota. |
| **Almoxarifado** | Itens de consumo e patrimônio, estoque mínimo, entradas/saídas e **empréstimos** (bolas, jogos) com prazo e aviso de atraso. |
| **Caixa e balancete** | Entradas e saídas com nota fiscal, estorno (nada é apagado) e **balancete mensal** pronto para imprimir. |
| **PDV** | Tela de vendas para eventos com botões grandes, Pix por QR Code e **fechamento de caixa** (sistema × contado). O sistema **não recebe dinheiro**, só registra. |
| **Campanhas e doações** | Metas, barra de progresso, doações em dinheiro (confirmadas pela Tesouraria) ou em itens. |
| **Chave Pix** | QR Code e "copia e cola". Trocar a chave exige aprovação do ADM da escola. |
| **Reuniões e atas** | Convocação (com aviso automático), atas com lista de presença, aprovação pelo Secretário-Geral, travamento e versões, impressão. |
| **Esportes** | Campeonatos por pontos corridos ou mata-mata, geração automática de jogos, placar ao vivo e classificação. |
| **Eventos, Avisos, Agenda, Demandas** | Planejamento com checklist e orçamento, mural interno, agenda unificada e demandas trazidas pelas turmas. |
| **Cadastro e carteirinhas** | Todo membro do grêmio já ganha a carteirinha (aparece no Perfil). Cadastro de alunos, membros, professores e funcionários (um a um ou em lote) e carteirinha digital com QR Code. O link da carteirinha funciona como **portal do sócio**, sem login. |
| **Portaria e acesso** | Regras por ponto de acesso (quem entra, dias e horários); leitura do QR com tela verde/vermelha e o motivo; bloqueio individual; registro de todas as entradas. |
| **Presença** | Confirma presença em reuniões e eventos lendo o QR da carteirinha pela câmera ou buscando pelo nome. A lista de presença pode ser importada na ata. |
| **Documentos** | Atas, ofícios, relatórios, declarações, comunicados e projetos escritos no próprio sistema (com modelos) ou importados do Word; depois é só gerar o PDF com o cabeçalho da escola. |
| **Formulários internos** | Perguntas de vários tipos, enviadas para todos, para setores ou para pessoas escolhidas; respostas em tabela e planilha. |
| **Chat** | Sala Geral (público), salas por setor, grupos e conversas privadas entre duas pessoas. |
| **Patrimônio** | Bens com plaqueta, foto, nota, valor, local e responsável; transferência, manutenção, baixa, histórico completo e relatório de inventário em PDF. |
| **Solicitações** | Orçamento, despesa (vai para o caixa ao ser aprovada), projeto e reserva de espaço, cada uma com suas etapas de aprovação. |
| **Ordens de serviço** | Cada O.S. tem número para localizar. Abertura completa (origem, prioridade, execução interna/externa, fornecedor, centro de custo, prazos, retorno programado), defeitos (grupo, defeito, solução), produtos e serviços com total, serviço a realizar e etapa atual. Fluxo: aberta → aprovação → execução → fechada (o que foi feito, custo, quem fez e setor). Concluída só volta a ser editada ou excluída depois de reaberta, com motivo e histórico. Plano de **manutenção preventiva** por data ou por uso, com quanto falta e geração da O.S. |
| **Financeiro** | Centro de custo, competência e fornecedor nos lançamentos; DRE em tempo real; relatório de prestação de contas para assembleia em PDF. |
| **Ficha médica** | Tipo sanguíneo, alergias, medicamentos, contato de emergência e plano de saúde. Só quem tem permissão vê, cada acesso é registrado, e o sócio (ou responsável) preenche por um link secreto. |
| **Pautas e votações** | Membros propõem assuntos; a pauta é organizada por reunião; votações abertas ou secretas, com quórum, ligadas a pautas ou projetos. |
| **Faltas** | Avisar que vai faltar, justificar falta com atestado e análise da Secretaria. |
| **Agenda e tarefas** | Compromissos (pessoais, do setor ou de todos), reuniões, eventos, reservas, jogos e tarefas num só lugar. |
| **Requisição de compra** | Material, matéria-prima, ferramenta, patrimônio, projeto ou outros, com itens cadastrados ou novos, marca, unidade e fornecedor sugerido. Presidência aprova → Financeiro aprova → responsável da escola (quando passa do limite ou o Financeiro pede). Todas as aprovações ficam **assinadas** (nome, cargo, assinatura desenhada, data e código). |
| **Compra e pedidos** | Financeiro escolhe o fornecedor por item, vê **a última compra (fornecedor e valor)** e o preço cadastrado; se o preço mudou, atualiza ou escolhe outro fornecedor (ou cadastra um novo). Cada fornecedor vira um **pedido com número**; forma de pagamento, origem do dinheiro (caixa, verba, doação…), e se foi presencial, retirada ou entrega (frete, prazo, rastreio). |
| **Recebimento** | Retirada/entrega: quem recebeu, data, se veio tudo, **nota fiscal com número e foto** (ou "sem nota fiscal") e avaliação do fornecedor. O saldo só entra no almoxarifado no recebimento. Impressão da requisição mostra onde buscar cada pedido. |
| **Devolução ao fornecedor** | Motivo, se a loja devolve o dinheiro (com previsão e baixa quando voltar), deixa como **crédito na loja** (usável como forma de pagamento) ou troca. |
| **Fornecedores** | Cadastro completo: CNPJ/CPF, IE, loja física e/ou online, plataforma (Mercado Livre, Shopee, site próprio…), link, contatos, endereço, horário, Pix; preços, compras, devoluções e nota média. |
| **Material completo** | Código, marca, modelo, foto, unidades de baixa (ex.: comprado em saco, baixa por unidade), unidade padrão, "exige O.S. para baixa", **estoque por lote** (o preço antigo não muda quando compra de novo mais caro — na baixa escolhe estoque antigo ou novo), histórico de compras e uso. |
| **Requisição de material** | Como no ERP: consumo para O.S./centro de custo/motivo, atendimento parcial, grade Solicitada/Atendida/Pendente/Devolvida/Sucata/Saldo, devolução (volta ao estoque ou vira sucata) e fechamento. |
| **Controle de ferramentas** | Controles numerados: com quem está, quais ferramentas, entrega e retorno (inclusive retorno parcial e envio para conserto). |
| **Cadastros das O.S.** | Grupos de defeito, defeitos, soluções, produtos e serviços pré-definidos (com valor) que aparecem como opção na O.S. |
| **Responsável da escola** | **Acesso a tudo.** Cadastra os membros (com **matrícula**), define cargos e permissões, cria **departamentos** dizendo o que fazem e seus acessos, escolhe **responsáveis por área** (um departamento ou uma ou mais pessoas: almoxarifado, ferramentas, patrimônio, portaria…), gestões (mandatos), vê o registro de ações, as cobranças e pede mais espaço. |
| **Avaplix (empresa)** | Só ela cria escolas e define/troca o responsável de cada uma. Controla planos, cota de arquivos, limite de membros e cobranças; acessa uma escola **como técnico só com uma O.S. de suporte aberta** (escolhe a O.S. ou abre uma nova antes de entrar; a escola é avisada quando o técnico entra e sai e vê a faixa amarela enquanto ele está presente). Ticket de **problema/defeito** abre O.S. de suporte sozinho; **dúvida** não (só o técnico abre se precisar); **sugestão** vai direto para a Avaplix. Envia **pop-ups** (manutenção, aviso, cobrança, notificação, atualização, novidade), que podem ser para todas as escolas ou uma só para cadastrar membros e dar acessos; atende os tickets de suporte; cadastra a própria equipe (administradores, técnicos, atendimento, financeiro). |

### Quem pode o quê (padrão — o ADM pode mudar)

| Cargo | Permissões |
| --- | --- |
| Presidente | ver todas as salas, aprovar requisições, reuniões, demandas, avisos, eventos |
| Vice-Presidente | ver todas as salas, reuniões, demandas — **herda tudo do Presidente quando ele marca ausência** |
| Secretário(a)-Geral | atas, **aprovar atas**, avisos, reuniões |
| 1º/2º Secretário(a) | atas, avisos |
| Tesoureiro(a)-Geral | caixa, **aprovar compras**, PDV, almoxarifado, campanhas, chave Pix |
| 1º/2º Tesoureiro(a) | caixa, PDV, almoxarifado |
| Imprensa | avisos |
| Cultura | eventos, campanhas |
| Esportes | esportes, almoxarifado (empréstimos) |
| Social / Meio Ambiente | campanhas |
| Eventos e Políticas Educacionais | eventos, PDV |

---

## Como colocar no ar (dá para fazer tudo pelo celular)

### 1. Criar o banco no Supabase
1. Crie uma conta em [supabase.com](https://supabase.com) e um projeto novo (região São Paulo).
2. Abra **SQL Editor → New query**, cole todo o arquivo [`supabase/schema.sql`](supabase/schema.sql) e toque em **Run**. (Pode rodar de novo sempre que o arquivo for atualizado; os dados não se perdem.)
3. (Recomendado) Em **Authentication → Sign In / Providers**, desligue **"Allow new users to sign up"**. O Agorê cria as contas pelo próprio banco, então ninguém de fora consegue se cadastrar.

### 2. Criar o acesso da Avaplix
No **SQL Editor**, rode (troque a senha):
```sql
select criar_superadm('admin', 'SuaSenhaForte123');
```
Para entrar como Avaplix no app: **Código da escola** = `avaplix`, **Usuário** = `admin`.
Os técnicos e o restante da equipe são cadastrados depois pelo próprio app, em **Equipe e técnicos**.
Essa função só funciona pelo SQL Editor; pelo app ninguém consegue usá-la.

### 3. Ligar o app ao Supabase
Em **Project Settings → API** copie a **Project URL** e a chave **anon public** e coloque em [`js/config.js`](js/config.js) (dá para editar direto no GitHub pelo celular).
Se deixar vazio, o app pede esses dados na primeira vez que abrir em cada aparelho.

### 4. Publicar o site
No GitHub: **Settings → Pages → Source: GitHub Actions**. A cada atualização, o site é publicado em `https://lina10037.github.io/Agor-/`.
Para usar domínio próprio depois: **Settings → Pages → Custom domain**.

### 5. Gerar o APK
**Actions → Gerar APK Android → Run workflow**. Quando terminar, baixe o arquivo **Agore-APK** no fim da página da execução e instale no celular.

### 6. Primeira escola
1. Entre como Avaplix e toque em **Nova escola**: informe nome, código (ex.: `ee-joao-silva`), plano e o usuário do responsável. O sistema mostra a senha provisória para entregar.
2. O responsável entra com o código da escola, troca a senha e cadastra os membros em **Membros e cargos**. Cada membro recebe usuário + senha provisória.

---

## Economia no plano gratuito do Supabase

| Limite grátis | Como o Agorê economiza |
| --- | --- |
| Banco 500 MB | Só texto no banco; botão para apagar chats com mais de 1 ano |
| Arquivos 1 GB | Fotos comprimidas no celular (WebP até ~1280 px), arquivos até 3 MB, **cota por escola** (padrão 50 MB) |
| Tráfego 5 GB/mês | Listas com limite, sem imagens pesadas, links de download temporários |
| Tempo real 200 conexões | Só o chat aberto e o placar aberto usam tempo real; o canal fecha ao sair da tela |
| Pausa após 7 dias parado | A tarefa **Manter Supabase ativo** (GitHub Actions) consulta o banco a cada 3 dias |

O painel da empresa mostra o uso do banco e dos arquivos, com alerta acima de 70%.

---

## Estrutura do código

```
index.html            página única do app
css/app.css           visual (mobile primeiro; menu lateral no computador)
js/app.js             login, layout e rotas
js/config.js          URL e chave do Supabase
js/lib/               conexão, estado, interface, arquivos, Pix, criação de contas
js/views/             uma tela por módulo
supabase/schema.sql   banco completo: tabelas, regras de segurança (RLS) e funções
.github/workflows/    site, APK e manter o Supabase ativo
```

Sem etapa de build: o site é HTML + JavaScript puro e roda direto no GitHub Pages.
Para testar no computador: `npx http-server . -p 8080` e abra `http://localhost:8080`.

## Segurança
- Cada escola só enxerga os próprios dados (regras RLS no banco, não só na tela).
- Salas privadas e arquivos privados são protegidos no banco e no armazenamento.
- Caixa não aceita apagar lançamentos; atas aprovadas ficam travadas; tudo importante vai para o registro de ações.
- Senhas provisórias são trocadas no primeiro acesso. Senha esquecida: o ADM da escola gera outra.

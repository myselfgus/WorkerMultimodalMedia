<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/marca/voither-fina-escuro.svg">
    <img src="docs/marca/voither-fina.svg" alt="Voither" width="240">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/marca/polypress-logo-escuro.svg">
    <img src="docs/marca/polypress-logo.svg" alt="Voither Polypress" width="340">
  </picture>
</p>

<h1 align="center">Voither Polypress · estúdio de mídia e documentos</h1>

<p align="center">
  <img alt="Em produção" src="https://img.shields.io/badge/status-em%20produ%C3%A7%C3%A3o-A8347F?style=flat-square">
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers%20%C2%B7%20Workflows%20%C2%B7%20Durable%20Objects-A8347F?style=flat-square">
  <img alt="Multimodal" src="https://img.shields.io/badge/m%C3%ADdia-voz%20%C2%B7%20imagem%20%C2%B7%20v%C3%ADdeo%20%C2%B7%20documentos-A8347F?style=flat-square">
</p>

---

O **WMM** é o estúdio de mídia e de escritório da plataforma. A partir de um pedido em texto, ele cria **voz natural**, **imagens**, **vídeos com áudio**, **apresentações narradas e ilustradas**, **diagramas**, **documentos com fórmulas**, **tabelas com gráficos** e **superfícies de interface** montadas na hora.

Ele existe para que os outros serviços não precisem saber gerar mídia. A página do médico, a página do paciente e os assistentes pedem "fala para este texto" ou "uma imagem assim" e recebem um endereço pronto. Cada trabalho fica registrado num espaço de trabalho com estado próprio e numa memória de longo prazo, para que o próximo pedido parta do que já foi feito.

Este repositório é o worker `wmm` (Cloudflare Workers, TypeScript).

## Sumário

- [Na Voither](#na-voither)
- [O que o WMM cria](#o-que-o-wmm-cria)
- [Arquitetura](#arquitetura)
- [Como um pedido vira mídia](#como-um-pedido-vira-mídia)
- [Voz](#voz)
- [Apresentações](#apresentações)
- [Vídeo](#vídeo)
- [Motor de escritório](#motor-de-escritório)
- [Superfícies de interface](#superfícies-de-interface)
- [Espaço de trabalho e memória](#espaço-de-trabalho-e-memória)
- [Onde a mídia fica](#onde-a-mídia-fica)
- [Pontos de acesso](#pontos-de-acesso)
- [Ligações com a plataforma](#ligações-com-a-plataforma)
- [Segurança](#segurança)
- [Recursos e dados](#recursos-e-dados)
- [Tecnologia](#tecnologia)
- [Comandos](#comandos)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Sobre esta cópia pública](#sobre-esta-cópia-pública)
- [Autoria](#autoria)

## Na Voither

A **Voither** é a plataforma. Cada módulo dela tem um nome, um ícone e uma cor. Este repositório é o **Voither Polypress** (Worker `wmm`).

| | Módulo | Papel | Cor | Código público |
|---|---|---|---|---|
| <img src="docs/marca/praticien.svg" alt="" height="22"> | Voither Praticien | médico | esmeralda `#00764F` | [StagePraticien](https://github.com/myselfgus/StagePraticien) |
| <img src="docs/marca/utente.svg" alt="" height="22"> | Voither Utente | paciente | safira `#3A58C3` | [WorkerPatientAgent](https://github.com/myselfgus/WorkerPatientAgent) |
| <img src="docs/marca/kalender.svg" alt="" height="22"> | Voither Kalender | agenda | água-marinha `#008399` | [StageSchedular](https://github.com/myselfgus/StageSchedular) |
| <img src="docs/marca/ambiance.svg" alt="" height="22"> | Voither Ambiance | consulta | rubi `#AF283D` | [StageAmbiance](https://github.com/myselfgus/StageAmbiance), [WorkerScribeMeetings](https://github.com/myselfgus/WorkerScribeMeetings) |
| <img src="docs/marca/sema.svg" alt="" height="22"> | Voither Sema | linguagem | ametista `#7945AB` | [StageSemiolex](https://github.com/myselfgus/StageSemiolex) |
| <img src="docs/marca/apotheca.svg" alt="" height="22"> | Voither Apotheca | prescrição | topázio `#AB7306` | [apotheca](https://github.com/myselfgus/apotheca) |
| <img src="docs/marca/ward.svg" alt="" height="22"> | Voither Ward | gestão | cornalina `#B64E10` | — |
| <img src="docs/marca/polypress.svg" alt="" height="22"> | **Voither Polypress** | mídia | turmalina `#A8347F` | [WorkerMultimodalMedia](https://github.com/myselfgus/WorkerMultimodalMedia) |

Infraestrutura comum aos módulos: [WorkerDevelopWorker](https://github.com/myselfgus/WorkerDevelopWorker), [UsersAccessEntrance](https://github.com/myselfgus/UsersAccessEntrance), [TrainingNewTrainees](https://github.com/myselfgus/TrainingNewTrainees), [LinguisticClinicalCorpus](https://github.com/myselfgus/LinguisticClinicalCorpus), [StageRTT](https://github.com/myselfgus/StageRTT), [StageMCP](https://github.com/myselfgus/StageMCP).

### Com quem este serviço conversa

```mermaid
flowchart LR
  n_wmm(["Voither Polypress<br/>wmm"]):::polypress
  n_dr_doctor["Voither Praticien<br/>dr-doctor"]:::praticien
  n_dr_doctor -->|"WmmRPC"| n_wmm
  classDef praticien stroke:#00764F,stroke-width:2px
  classDef polypress stroke:#A8347F,stroke-width:2px
  style n_wmm stroke-width:4px
```

As setas vêm das ligações de serviço declaradas no `wrangler.jsonc` deste repositório e dos outros repositórios públicos da Voither. O rótulo da seta é o ponto de entrada chamado (`fetch` quando a chamada é HTTP).

## O que o WMM cria

| Mídia | Como |
|---|---|
| Voz | fala natural em português, com o texto antes reescrito para soar falado |
| Imagem | geração a partir de descrição |
| Vídeo | clipes curtos; a variante com áudio é gerada de forma durável |
| Apresentação | slides ilustrados, com narração em cada slide |
| Diagrama | Mermaid, com página para ver e editar o código |
| Documento | Markdown com fórmulas (LaTeX, renderizadas com KaTeX), pronto para imprimir |
| Tabela e gráfico | dados organizados com visualização |
| Superfície de interface | componentes de um catálogo fixo, com a estrutura conferida antes de exibir |

## Arquitetura

```mermaid
flowchart LR
  subgraph entradas[Entradas]
    mcp[MCP<br/>assistentes]
    rpc[WmmRPC<br/>outros workers]
    ui[Estúdio web<br/>e API]
  end

  subgraph worker[worker wmm]
    tools[Ferramentas<br/>mesma lista para MCP e RPC]
    st[StudioAgent<br/>um por espaço de trabalho · SQLite]
    wf[[StudioWorkflow]]
    of[Motor de escritório<br/>diagramas, documentos, tabelas, interface]
    cli[Cliente dos modelos]
  end

  subgraph dados[Dados]
    r2[(Mídia no R2<br/>área wmm-media/)]
    mem[(Agent Memory<br/>wmm)]
  end

  mod{{Modelos multimodais<br/>texto, voz, imagem e vídeo}}

  mcp --> tools
  rpc --> tools
  ui --> tools
  tools --> cli
  tools --> of
  tools --> st
  st --> wf
  wf --> cli
  cli --> mod
  cli --> r2
  of --> r2
  tools --> mem
```

| Recurso | Uso |
|---|---|
| Durable Object `StudioAgent` (SQLite) | estado de cada espaço de trabalho: metadados, revisões de artefatos, notas e tarefas |
| Workflow `StudioWorkflow` | apresentações e vídeo com áudio, que levam minutos |
| R2 | toda a mídia, numa área própria |
| Agent Memory `wmm` | memória de longo prazo do estúdio |
| Secrets Store | credenciais dos modelos |

O MCP e o RPC chamam **a mesma lista de ferramentas**. Não há duas implementações: o RPC tem um método para cada ferramenta e um `callTool` genérico, e ambos passam pelo mesmo código que o MCP.

## Como um pedido vira mídia

Trabalhos curtos (voz, imagem, diagrama, documento) voltam na mesma chamada. Trabalhos longos viram uma tarefa durável, e quem pediu acompanha pelo estado do espaço de trabalho.

```mermaid
sequenceDiagram
  autonumber
  participant U as Assistente ou worker
  participant M as WMM
  participant A as StudioAgent
  participant W as StudioWorkflow
  participant G as Modelos
  participant R as R2

  U->>M: generate_presentation (tema, nº de slides)
  M->>A: registra a tarefa
  M->>W: inicia o workflow
  M-->>U: id da tarefa
  W->>A: marca como em andamento
  W->>G: roteiro, imagens e narração
  G-->>W: mídia
  W->>R: grava os arquivos
  W->>A: registra a conclusão e os endereços
  U->>M: workspace_state
  M-->>U: tarefa concluída, com os links
```

Se a geração falhar, o workflow registra a falha na tarefa, para que o estado nunca fique preso em "em andamento".

## Voz

```mermaid
flowchart LR
  texto[Texto escrito] --> reescreve[rewrite_for_tts<br/>reescreve para ser falado]
  reescreve --> tts[generate_speech<br/>voz e modelo escolhidos]
  tts --> pcm[Áudio bruto, 24 kHz mono]
  pcm --> wav[Cabeçalho WAV acrescentado<br/>duração estimada]
  wav --> r2[(R2)]
  r2 --> player[Página de reprodução<br/>e endereço direto]
```

Um texto escrito para ser lido soa mal quando falado: tem siglas, parênteses, listas e números. Por isso existe uma etapa separada de reescrita, que transforma o texto antes de mandar à voz. Há dez vozes disponíveis, cada uma com um estilo (informativa, firme, conversacional, calorosa e assim por diante), e a lista de vozes e modelos pode ser consultada por ferramenta.

O modelo de voz devolve áudio bruto. O WMM acrescenta o cabeçalho WAV para o arquivo tocar em qualquer lugar e calcula a duração a partir do tamanho.

## Apresentações

Uma apresentação é gerada em três frentes, a partir de um tema ou de um conteúdo pronto.

```mermaid
flowchart TD
  tema[Tema ou conteúdo] --> roteiro[Roteiro: título, tópicos<br/>e fala de cada slide]
  roteiro --> par{Para cada slide}
  par --> img[Imagem ilustrativa]
  par --> voz[Narração]
  img --> deck[Página da apresentação]
  voz --> deck
  roteiro --> deck
  deck --> r2[(R2)]
```

A página resultante é um arquivo só, com navegação entre os slides e a narração de cada um. Imagens e narração podem ser desligadas no pedido, quando só o roteiro interessa.

## Vídeo

Há dois caminhos. O vídeo simples usa um modelo de vídeo e volta quando fica pronto. O **vídeo com áudio** usa um modelo que gera imagem e som juntos, em segundo plano do lado do provedor, e por isso roda no workflow.

```mermaid
stateDiagram-v2
  [*] --> Registrada: generate_omni_video
  Registrada --> EmAndamento: workflow iniciou
  EmAndamento --> Consultando: pedido aceito pelo modelo
  Consultando --> Consultando: a cada 10 s, até 13 min
  Consultando --> Concluida: vídeo recebido e gravado
  Consultando --> Falhou: erro, cancelamento ou prazo
  Concluida --> [*]
  Falhou --> [*]
```

A duração pedida é ajustada para a faixa aceita, de 3 a 15 segundos, com 10 como padrão.

## Motor de escritório

Diagramas, documentos e tabelas não passam por modelo de mídia. O WMM recebe o conteúdo, monta uma página pronta e grava.

| Ferramenta | Entrada | Página gerada |
|---|---|---|
| `create_mermaid_diagram` | código Mermaid, tipo e explicação | o diagrama renderizado e o código, para ver e editar |
| `create_document` | Markdown com fórmulas, título e subtítulo | documento formatado, com fórmulas e versão para impressão; pode levar a narração junto |
| `create_data_table` | colunas, linhas e tipo de gráfico | tabela e gráfico |

Cada artefato criado entra nas revisões do espaço de trabalho, então é possível saber o que mudou de uma versão para outra.

## Superfícies de interface

`generate_ui_surface` recebe uma árvore de componentes e a transforma numa página. A árvore só pode usar componentes de um catálogo fixo: superfície, texto, botão, selo, faixa de aviso, estado vazio, cartão em camadas, tabela, bloco de código, abas e métrica.

```mermaid
flowchart TD
  arvore[Árvore de componentes recebida] --> obj{É um objeto com raiz<br/>e mapa de elementos?}
  obj -->|não| recusa[Recusada, com o motivo]
  obj -->|sim| tipos{Todo elemento é de um<br/>tipo do catálogo?}
  tipos -->|não| recusa
  tipos -->|sim| raiz{A raiz existe<br/>no mapa?}
  raiz -->|não| recusa
  raiz -->|sim| render[Página montada e gravada]
```

A conferência acontece antes de qualquer coisa ser exibida. Como a árvore costuma vir de um modelo, validar contra um catálogo fechado é o que impede que conteúdo arbitrário vire interface.

## Espaço de trabalho e memória

Cada espaço de trabalho é um `StudioAgent` com o seu próprio banco.

```mermaid
erDiagram
  workspace_meta ||--o{ artifact_revisions : "tem"
  workspace_meta ||--o{ studio_notes : "tem"
  workspace_meta ||--o{ studio_tasks : "tem"
  workspace_meta {
    text id PK
    text title
    text default_voice
    text language_code
    text updated_at
  }
  artifact_revisions {
    text id PK
    text artifact_id
    int version
    text kind
    text title
    text media_url
    text player_url
  }
  studio_notes {
    text id PK
    text role
    text content
    text artifact_id
  }
  studio_tasks {
    text id PK
    text kind
    text status
    text output_id
    text error
  }
```

Além do estado do espaço, há a memória de longo prazo, com duas ferramentas: `memory_remember` guarda um fato ou uma preferência (por exemplo, a voz preferida ou o estilo das apresentações) e `memory_recall` recupera o que é relevante para um pedido.

## Onde a mídia fica

Toda a mídia vai para uma área própria do WMM no R2, com um registro por arquivo (tipo, modelo, espaço de trabalho, tamanho e duração). Cada mídia tem três endereços:

| Endereço | Para quê |
|---|---|
| `/media/<chave>` | o arquivo, com suporte a intervalo, para tocar e avançar |
| `/player/<id>` | uma página de reprodução |
| lista de mídias | por tipo e por espaço de trabalho |

## Pontos de acesso

### Ferramentas (MCP e RPC)

| Ferramenta | O que faz |
|---|---|
| `list_voices_and_models` | vozes e modelos disponíveis |
| `rewrite_for_tts` | reescreve um texto para ser falado |
| `generate_speech` | fala natural |
| `generate_image` | imagem |
| `generate_video` | vídeo |
| `generate_omni_video` | vídeo com áudio, de forma durável |
| `generate_presentation` | apresentação narrada e ilustrada |
| `create_mermaid_diagram` | diagrama |
| `create_document` | documento com fórmulas |
| `create_data_table` | tabela e gráfico |
| `generate_ui_surface` | superfície de interface |
| `workspace_state` | estado do espaço de trabalho e das tarefas |
| `memory_remember`, `memory_recall` | memória de longo prazo |
| `list_media_assets` | mídias criadas |

O servidor MCP também oferece dois modelos de pedido prontos: narrar um conteúdo e montar uma apresentação sobre um tema.

### HTTP

| Rota | O que faz |
|---|---|
| `/mcp` | servidor MCP |
| `GET /` | estúdio web |
| `POST /api/tts`, `/api/presentation`, `/api/mermaid`, `/api/document`, `/api/sheet`, `/api/genui` | as mesmas operações, para o estúdio |
| `GET /api/assets`, `/api/workspace` | mídias e estado |
| `POST /api/rpc` | chamada genérica de ferramenta |
| `GET /media/<chave>`, `/player/<id>` | arquivo e página de reprodução |
| `GET /api/health` | verificação de funcionamento |

### RPC (`WmmRPC`)

Um método por ferramenta (`generateSpeech`, `generateImage`, `generatePresentation`, `createDocument` e os demais), mais `listTools()` e `callTool(nome, args)` para quem prefere a forma genérica.

## Ligações com a plataforma

| Quem chama | Para quê |
|---|---|
| [Praticien](https://github.com/myselfgus/StagePraticien) | imagens na conversa do médico, fala das respostas e as demais mídias, pela ferramenta `wmm` |
| [Utente](https://github.com/myselfgus/StageUsager) | imagens na conversa do paciente e voz das respostas e de "Seu caso" |
| Assistentes, pelo MCP | todas as ferramentas |

O WMM não chama outros serviços da plataforma. Ele depende só dos modelos e do armazenamento.

## Segurança

- **Credenciais dos modelos** ficam no Secrets Store e nunca entram em pedido a modelo.
- **Escrita restrita** à área de mídia do WMM.
- **Superfícies de interface** são validadas contra um catálogo fechado antes de exibir.
- **Páginas geradas** escapam os textos recebidos.

## Recursos e dados

Onde este Worker guarda dados e o que ele usa da Cloudflare, lido do `wrangler.jsonc`.

```mermaid
flowchart LR
  W(["Worker<br/>wmm"])
  W --- r1[("R2<br/>wai-bucket")]
  W --- r2{{"Durable Object<br/>StudioAgent"}}
  W --- r3[/"Workflow<br/>wmm-studio-workflow"/]
  W --- r4["Workers AI"]
  W --- r5["Agent Memory"]
  W --- r6["Browser Rendering"]
  W --- r7["Worker Loader"]
  W --- r8["Secrets Store"]
```

| Recurso | Nome | Binding |
|---|---|---|
| R2 | `wai-bucket` | `BUCKET` |
| Durable Object | `StudioAgent` | `STUDIO_AGENT` |
| Workflow | `wmm-studio-workflow` | `STUDIO_WORKFLOW` |
| Workers AI | — | — |
| Agent Memory | — | — |
| Browser Rendering | — | — |
| Worker Loader | — | — |
| Secrets Store | — | — |

## Tecnologia

| Camada | Escolha |
|---|---|
| Execução | Cloudflare Workers, TypeScript |
| Estado | Durable Objects com SQLite |
| Processo durável | Workflows |
| Modelos | Vertex AI: texto, voz, imagem e vídeo |
| Dados | R2, Agent Memory, Secrets Store |
| Páginas | Mermaid, KaTeX |
| Assistentes | MCP |
| Testes | Vitest |

## Comandos

| Comando | O que roda |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | `wrangler deploy --dry-run` |
| `npm run deploy` | `wrangler deploy` |
| `npm run test` | `vitest run` |

Nesta cópia, os endereços e identificadores do `wrangler.jsonc` são exemplos. Para publicar, é preciso trocar pelos da própria conta Cloudflare.

## Estrutura do repositório

```
src/
  index.ts            rotas, mídia e página de reprodução
  mcp.ts              ferramentas e servidor MCP
  rpc.ts              WmmRPC
  studio-agent.ts     StudioAgent: estado do espaço de trabalho
  workflow.ts         StudioWorkflow: apresentações e vídeo com áudio
  gemini-client.ts    cliente dos modelos: texto, voz, imagem e vídeo
  omni-video.ts       vídeo com áudio
  presentation.ts     roteiro, imagens, narração e página da apresentação
  artifacts.ts        diagramas, documentos, tabelas e superfícies
  storage.ts          gravação e lista de mídias
  studio-ui.ts        estúdio web
  env.ts              ligações do worker
test/                 testes
docs/marca/           identidade visual
```

## Sobre esta cópia pública

- **Estado do código:** igual ao da fonte em 04/12/2026 (commit `da66221` da fonte).
- **O que muda em relação à fonte:** 2 arquivos, em que endereços e identificadores de implantação foram trocados por exemplos. Os outros arquivos de código são idênticos, um a um.
- **O que não vem:** as notas internas de desenvolvimento e o histórico de commits, que ficam na fonte.
- **Uso:** público para leitura; todos os direitos reservados. Veja [LICENSE](LICENSE).

## Autoria

Criado e mantido por **Gustavo Mendes e Silva** (IREAJE). Contato: doctor@drgustavomendes.com.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/marca/modulos-escuro.svg"><img src="docs/marca/modulos.svg" alt="Módulos da Voither: Praticien, Utente, Kalender, Ambiance, Sema, Apotheca, Ward e Polypress" width="520"></picture></p>

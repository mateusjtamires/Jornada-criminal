# T&M — Jornada Criminal

PWA cooperativa em português do Brasil. [Abrir no GitHub Pages](https://mateusjtamires.github.io/Jornada-criminal/).

No Android, use Chrome → Adicionar à tela inicial. No iPhone, use Safari → Compartilhar → Adicionar à Tela de Início. O botão **Instalar** da interface mostra as instruções quando o navegador não oferece o instalador.

## Arquitetura

- GitHub Pages serve a interface e o cache de instalação. As partidas, inclusive no mesmo aparelho, usam conexão para dados, sincronização e IA.
- Supabase Auth cria uma identidade por navegador. Uma sala remota aceita titular e uma pessoa convidada. O convite tem 160 bits de entropia, expira na prática após ocupar a segunda vaga e fica no fragmento do link. Salas e histórico ficam no Postgres. O Realtime anuncia revisões aos participantes e a consulta periódica cobre interrupções do canal.
- A função Edge verifica o token no Supabase Auth, autoriza cada operação contra o registro da sala e usa revisão otimista na gravação. Nunca envie a chave de serviço ou a chave Gemini à interface.
- O catálogo público lista nomes e tipos de crime. Os dossiês, suspeitos, segredos e soluções ficam em um catálogo AES-256-GCM que a função Edge abre com um segredo. O navegador só recebe o dossiê do caso atual e a solução no encerramento.
- O Gemini recebe a ficha do suspeito e o histórico desse interrogatório. A função limita o consumo por minuto e por dia. A voz usa síntese em pt-BR do sistema e revela a transcrição ao terminar ou em caso de falha.
- SQL, autenticação anônima, Realtime e Edge Functions permitem manter a implementação em um projeto Supabase. Firebase também oferece autenticação e Firestore no plano Spark, mas o deploy de Cloud Functions exige Blaze. Confirme a disponibilidade e as cotas do Supabase Free e do Gemini no projeto/região antes da ativação. Use um projeto Gemini sem faturamento habilitado.

## Ativação

A interface publicada usa `config.js`. O processo de implantação está em `scripts/activate.sh`, para execução pelo mantenedor em ambiente Cloud com as credenciais apropriadas. Ele aplica a migração, habilita sessões anônimas, instala os segredos, publica a função e gera a configuração pública. A função valida o token no Auth mesmo com a validação JWT legada do gateway desativada. Publique o `config.js` resultante na branch `main`.

Variáveis necessárias no ambiente de implantação: `SUPABASE_PROJECT_REF`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `GEMINI_API_KEY` e `JORNADA_CASE_KEY`. As duas primeiras podem ser públicas. As demais pertencem ao ambiente de implantação ou ao gerenciador de segredos.

Antes de abrir o jogo a terceiros, configure limites de Auth e CAPTCHA conforme o volume de acesso previsto. Para uma campanha privada, compartilhe o convite apenas com a outra pessoa. Limpar os dados do navegador apaga a identidade que permite retomar a sala naquele aparelho.

## Testes

Execute `node --test tests/*.test.mjs` com Node 24+. A suíte de integração inclui simulação do Supabase e do Gemini quando `JORNADA_CASE_KEY` está disponível. Os testes de regras da campanha executam sem a chave. A suíte de navegador em `tests/browser.mjs` usa Playwright e Chromium para simular dois aparelhos, a conexão e a síntese de voz.

Para acrescentar casos, preserve IDs estáveis, mantenha pelo menos quatro suspeitos e acrescente os novos casos ao fim do catálogo. O progresso, a pontuação máxima e os bloqueios são calculados pelo tamanho do catálogo.

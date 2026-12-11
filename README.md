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

A interface publicada usa `config.js` com a URL e a chave publicável do projeto. Execute `scripts/activate.sh` em um ambiente Cloud com Node 24+ para registrar a migração, habilitar sessões anônimas, instalar o segredo do catálogo e publicar a função Edge. A função valida cada token no Supabase Auth. A implantação usa a API administrativa e dispensa acesso direto ao banco.

Forneça `SUPABASE_PROJECT_REF`, `SUPABASE_ACCESS_TOKEN` e `JORNADA_CASE_KEY` pelo ambiente de execução. Guarde as duas credenciais privadas no gerenciador de segredos. Use um token administrativo temporário para a implantação e revogue-o após a verificação. O script também aceita `GEMINI_API_KEY` quando ela já estiver disponível.

### Gemini

1. No [Google AI Studio](https://aistudio.google.com/api-keys), crie uma chave em um projeto sem faturamento habilitado e confira se a sua região e o modelo têm cota gratuita.
2. Em **Edge Functions → Secrets**, no projeto Supabase, salve o valor como `GEMINI_API_KEY`. Guarde a chave apenas no gerenciador de segredos.
3. Abra uma investigação e envie uma pergunta a um suspeito. Se o modelo padrão `gemini-3.1-flash-lite` não estiver disponível no seu projeto gratuito, configure `GEMINI_MODEL` com um modelo gratuito compatível. O limite diário do aplicativo é de 50 chamadas por padrão e pode ser ajustado com `JORNADA_AI_DAILY_LIMIT`.

Antes de abrir o jogo a terceiros, configure limites de Auth e CAPTCHA conforme o volume de acesso previsto. Para uma campanha privada, compartilhe o convite apenas com a outra pessoa. Limpar os dados do navegador apaga a identidade que permite retomar a sala naquele aparelho.

## Testes

Execute `node --test tests/*.test.mjs` com Node 24+. A suíte de integração inclui simulação do Supabase e do Gemini quando `JORNADA_CASE_KEY` está disponível. Os testes de regras da campanha executam sem a chave. Após a implantação, `node scripts/smoke.mjs` verifica o projeto real e cria uma sala de teste. A opção `--gemini` também envia uma pergunta e verifica o histórico. A opção `--full` percorre os cinco casos nos modos presencial e remoto. A suíte de navegador em `tests/browser.mjs` usa Playwright e Chromium para simular dois aparelhos, a conexão e a síntese de voz.

Para acrescentar casos, preserve IDs estáveis, mantenha pelo menos quatro suspeitos e acrescente os novos casos ao fim do catálogo. O progresso, a pontuação máxima e os bloqueios são calculados pelo tamanho do catálogo.

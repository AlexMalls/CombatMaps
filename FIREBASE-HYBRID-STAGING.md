# CombatMaps — migração híbrida (staging)

**Não publicar em produção ainda.** A flag em `firebase-hybrid-config.js` está habilitada exclusivamente no projeto `combatmaps-teste`. A branch main não foi modificada.

## Referência de produção — 15/12/2026
Dados informados pelo responsável por capturas do Firebase Console:
- Authentication: Google e Anônimo habilitados.
- RTDB: https://combatmaps-5f734-default-rtdb.firebaseio.com/ ; árvore de dados vazia (null). Métricas de uso do RTDB ainda não fornecidas.
- Firestore, últimas 24 h (14–15/12): 802 leituras, 181 gravações, exclusões sem valor numérico exibido; pico de 18 listeners e 7 conexões ativas.
- Estes são contadores agregados de referência, não um benchmark isolado de duração conhecida. A URL de produção não deve ser utilizada no primeiro teste isolado.

## Divisão
- Firestore: projeto permanente (cenas, tokens, estados, configurações globais, posições definitivas). A aprovação grava um recibo imutável por pedido junto das posições definitivas na mesma transação, para que uma queda entre os bancos não aplique o movimento duas vezes.
- Realtime Database: `combatmaps/v2/live/{uid}/{connection}` (presença e ferramentas); `requests/{uid}/{tab}/{id}`, `decisions/{uid}/{tab}/{id}`, `removed/{uid}/{tab}` (expulsão). Os caminhos são independentes por sessão. Decisões antigas são removidas oportunisticamente após 24h, quando o mestre decide novos pedidos; recibos e tombstones permanecem até política de retenção validada.
- `onDisconnect().remove()` registrado antes da presença, novamente a cada reconexão. Sem heartbeat de presença ou de marcação parada no modo híbrido. Escritas de ferramentas limitadas a 100 ms no RTDB (até 10 Hz), com amostragem local a cada 16 ms e coalescência durante a confirmação de rede. Firestore legado permanece em 150 ms, diferenças por célula, campo e token. Pedidos não são retransmitidos pelo timer.
- Imagens e preferências do navegador permanecem no mecanismo original.

- Interpolação visual local de 100 ms para a régua e as guias de destaque remotas, com transição de opacidade das células. Não altera a movimentação de tokens, os valores oficiais da grade nem a quantidade de envios. Respeita movimento reduzido e limpa animações ao mudar de cena ou desconectar.

## Configurar o teste
1. Exportar o projeto em produção e conferir que a fila legada está vazia antes de qualquer corte. Usar um projeto Firebase de teste separado na primeira validação de ponta a ponta.
2. Habilitar Authentication > Sign-in method > Anonymous (sem tela adicional de login). Obter a URL exata da instância RTDB e a configuração Web do projeto de teste.
3. Revisar e validar `database.rules.json` e `firestore.rules` no Firebase Emulator Suite antes de publicar regras **somente no projeto de teste**. Confirmar o alvo pelo CLI; não executar deploy padrão em produção.
4. Em uma cópia da branch, configurar `firebase-hybrid-config.js`: `enabled: true`, `databaseURL` com a URL do teste e `firebaseConfig` com o objeto Web do teste. Servir o HTML por HTTP(S).
5. A autenticação anônima cria o UID automaticamente. Na máquina do Mestre, conferir o UID no console do navegador (F12, mensagem "UID da sessão"). Com acesso administrativo, criar no RTDB `combatmaps/v2/masters/{uid}` com booleano true e no Firestore `projects/main/masters/{uid}` como documento existente. Recarregar. Jogadores não recebem essa autorização. Não distribuir credenciais administrativas. A escolha de Mestre continua na interface; as novas operações privilegiadas dependem da autorização do UID.
6. Importar o backup apenas no ambiente de teste e abrir 7 contextos independentes (1 Mestre e 6 jogadores). Confirmar entrada, nomes, troca de cenas, régua, formas de destaque, movimentos, aprovar/recusar, expulsar, troca de papel, desconexão e reconexão. Testar também negação de escrita em sessão de outro jogador e de expulsão por jogador.
7. Após validar, repetir com a versão anterior e a nova versão em janelas equivalentes, nunca misturando clientes antigos e novos na mesma mesa.

## Medição comparável de consumo real
Usar Firebase Console (Usage do Firestore e do Realtime Database; mesma região/contas/cenário e janela), anotar leituras/gravações/exclusões do Firestore, bytes baixados/armazenados do RTDB e conexões simultâneas. Registrar os contadores imediatamente antes e depois de cada ensaio e aguardar a atualização das métricas antes de calcular deltas. Registrar duração e latência percebida. Repetir o mesmo roteiro em cada versão:
- 2 min sem interação com seis jogadores e Mestre conectados.
- 2 min com destaque parado por participante.
- 2 min de ferramentas em movimento simultâneo.
- 6 propostas, aprovar/recusar, desconectar/reconectar e expulsar.
- Repetir pelo menos três vezes; comparar deltas e não totais acumulados de períodos diferentes.

## Validação executada nesta branch
`node firebase-live.test.js` e `node firebase-requests.test.js` (transportes simulados): 6 jogadores + Mestre; 120 s virtuais com marcação estática e zero chamadas de escrita; alteração de uma célula envia uma única diferença; desconectar, reconectar e expulsar. Seis pedidos independentes; repetição de pedido sem nova escrita; falha simulada depois da transação Firestore recuperada pelo recibo sem duplicar movimento; origem de token obsoleta recusada.
Esses testes **não são consumo faturado**, não executam o navegador, não validam regras no emulador e não substituem o teste real. Nenhum contador de produção foi medido nesta etapa.

## Pontos de atenção antes de publicar
- Não adivinhar a URL/região RTDB criada. Confirmar Anonymous Auth e os UIDs autorizados do Mestre.
- As regras legadas do Firestore ainda permitem escrita pública no projeto permanente; foram preservadas para não interromper a versão publicada. Rever endurecimento em uma migração separada de autorização; uma role selecionada no navegador não é autorização de segurança.
- Testar aprovação concorrente por dois Mestres e recuperação se a expulsão for gravada no RTDB, mas a recusa dos pedidos falhar (a expulsão continua, o Mestre pode recusar o pedido remanescente).
- Validar retenção dos recibos Firestore e tombstones de expulsão; não aplicar remoção automática sem validar as implicações de reprocessamento.
- Só habilitar a flag após testes de navegador, regras e métricas reais. Reverter a flag e recarregar todos os clientes se necessário, depois de drenar a fila RTDB.

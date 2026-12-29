# Fa1th Ranked Bot

## Instalação
1. `npm install`
2. Copie `.env.example` para `.env` e preencha TOKEN e OWNER_ID.
3. Os ícones (pasta `icons`) já vêm prontos e são enviados como emojis do bot ao iniciar.
4. `npm start`

## Portal do desenvolvedor
Ative os intents **Server Members** e **Message Content**.
Permissões do bot: Ver canais, Enviar mensagens, Embed links, Ler histórico, Criar tópicos privados,
Enviar mensagens em tópicos, Gerenciar tópicos, Gerenciar apelidos, Gerenciar mensagens.
O cargo do bot deve ficar ACIMA dos cargos dos jogadores (para trocar apelidos).

## Uso
- `/painel-config`: tudo (canais, acesso, ranked, loja, embeds, geral).
- `!fila 1v1|2v2|3v3|4v4` nos canais definidos como Mobile/Emulador.
- `/perfil`: rank e points do jogador.
- Mande ID e senha em duas linhas (ex.: `1234567890` e `00`) para gerar o embed Sala Criada.

Banco provisório: tudo (config, ranking, loja) é apagado ao reiniciar o bot.

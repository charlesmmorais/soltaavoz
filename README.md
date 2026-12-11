# 🎤 Solta a Voz

Karaokê em grupo. **A TV é o palco**: toca a música, mostra as notas e a letra acendendo sílaba por sílaba. **O celular é o microfone**: escuta você cantar, mede a afinação e manda tudo para a TV em tempo real.

Irmão do [Gira Letra](https://github.com/charlesmmorais/giraletra) e do [Magnata Brasília](https://github.com/charlesmmorais/monopolio), com a mesma base de salas, QR code e telas.

## Como jogar

1. Abra o endereço do jogo na TV ou no computador (ex.: `soltaavoz.fly.dev`). Telas grandes viram o palco automaticamente.
2. Nos celulares, escaneie o QR code. O primeiro a entrar vira o **anfitrião 👑**.
3. Até **duas pessoas** tocam em **🎤 Quero cantar**. O anfitrião escolhe a música, a dificuldade e se a **voz guia** toca junto.
4. Quem vai cantar toca em **📏 Calibrar atraso** uma vez: a TV toca bipes e o celular mede o atraso do som.
5. **▶ Começar.** Segure o celular perto da boca e solte a voz. Quem não está cantando manda reações 👏🔥😍 que sobem na TV e contam para o prêmio de plateia mais animada.

## Pontuação

- Até **10.000 pontos** por música: 9.000 pelas notas e 1.000 de bônus pelas frases bem cantadas.
- Vale a nota certa em **qualquer oitava**. Cantar 80% de uma nota já dá a nota cheia.
- **Notas douradas** valem o dobro. Acertos seguidos formam **combo**.
- Dificuldade: Fácil (±1,6 semitom), Normal (±1) e Difícil (±0,55).
- Notas finais: **S** Lenda do palco · **A** Afinadíssimo · **B** Mandou bem · **C** Chuveiro aprovado · **D** Coragem é tudo.
- Prêmios: 🔥 maior combo, 🏅 ouro puro, 🎯 afinação certeira e 📣 plateia mais animada.

## Músicas

**Catálogo embutido (funciona em qualquer lugar):** melodias e letras em domínio público, tocadas por uma banda virtual com arranjo próprio para cada uma: ninar (piano e caixinha de música), folk (violão e sinos), country (banjo e baixo alternado), valsa (harpa e cordas) e pop-rock (bateria completa e piano elétrico). Tem reverberação de sala, compressor e voz guia opcional:

| Música | Origem |
|---|---|
| Brilha, Brilha, Estrelinha | melodia tradicional francesa; letra popular |
| Frei Martinho | Frère Jacques; versão popular em português |
| Seu Lobato | Old MacDonald; versão popular brasileira |
| Noite Feliz | Franz Gruber (1818); letra em português de Pedro Sinzig |
| Hino do Solta a Voz | Ode à Alegria, de Beethoven; letra original do jogo |

As transcrições estão em `public/shared/songs.mjs`, numa notação simples (`Nota:duração:sílaba`). Dá para corrigir ou acrescentar músicas ali.

**Músicas próprias (só quando o jogo roda em casa):** na TV, toque em **📁 Carregar música própria** e escolha um arquivo de letra sincronizada no formato aberto **UltraStar (.txt)** e o arquivo de áudio correspondente. O áudio nunca sai da TV; o servidor recebe só as notas e a letra, guarda na memória da sala e apaga quando ela fecha. Use apenas arquivos que você tem o direito de usar.

No site público (`PUBLIC_MODE=1`, padrão no Fly.io) essa opção fica desligada.

## Rodar em casa

Precisa do [Node.js](https://nodejs.org) 18 ou mais novo.

```bash
npm install
npm run https
```

O navegador só libera o microfone em conexões seguras. Por isso, em casa, use `npm run https`: o servidor cria um certificado próprio na pasta `.cert/`. Na primeira vez, cada aparelho mostra um aviso de segurança; toque em **Avançado → Continuar**. Com `npm start` (HTTP), dá para assistir e reagir, mas não para cantar pela rede.

Sem TV, o celular do anfitrião toca o acompanhamento.

## Publicar no Fly.io

```bash
fly auth login
fly apps create soltaavoz
fly deploy --ha=false
```

Use sempre `--ha=false`, porque as salas ficam na memória de uma única máquina.

## Como funciona

- **Afinação:** o celular roda o algoritmo YIN sobre o microfone cerca de 30 vezes por segundo, compara com a nota esperada e calcula os pontos ali mesmo. Para a TV vão só amostras leves (tempo e nota) e o placar.
- **Sincronia:** os relógios são sincronizados com o servidor. A TV corrige o início quando o áudio real atrasa, e a calibração por bipes compensa o atraso do som da TV até o microfone.
- **Ruído:** durante a contagem, o celular mede o som ambiente para separar a sua voz da música.

```
server.mjs               salas, QR code, canais ao vivo, HTTPS local
public/shared/music.mjs  notas, notação própria, UltraStar e acordes automáticos
public/shared/songs.mjs  catálogo em domínio público
public/shared/pitch.mjs  detector de afinação (YIN)
public/shared/scoring.mjs pontuação, combo e notas finais
public/shared/synth.mjs  acompanhamento sintetizado e bipes de calibração
public/tv.*              palco: faixa de notas, letra, efeitos
public/index.html        microfone, afinador e plateia (+ phone.js)
test/                    música, pontuação e duelo ponta a ponta
```

`npm test` roda tudo em poucos segundos.

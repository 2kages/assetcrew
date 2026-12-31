# AssetCrew

[English](README.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español**

Señala un asset. Dile a tu agente qué cambiar. Lleva al juego solo lo que hayas aprobado.

<a href="docs/media/assetcrew.mp4"><img src="docs/media/assetcrew.gif" width="100%" alt="Se menciona un ciclo de caminata en el chat con una queja; el agente lo corrige y la nueva versión se compara y se aprueba. Después se mencionan dos personajes a la vez y el agente dibuja a uno montado en el otro"></a>

[Prueba la demo en línea](https://assetcrew.2kages.com/) (tus cambios se quedan en tu navegador), ve al [inicio rápido](#inicio-rápido) o lee las [guías](docs/README.md).

> [!TIP]
> **Lo más rápido: deja que tu agente lo instale.** Pega esto en Claude Code, Codex, Antigravity o cualquier agente que pueda ejecutar comandos. Tú solo miras y apruebas.

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top: install it, link the
`assetcrew` command and the skills, start the studio in the background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md says. Do not move or
rename anything in my game, do not approve anything, and ask before you spend money.
At the end give me the address and tell me what to look at first.
```

Los agentes crean arte para juegos más rápido de lo que nadie puede revisarlo. Juzgarlo sigue siendo trabajo de una persona: ¿se deslizan los pies?, ¿encaja este jefe en este juego?, ¿cuál de las diez versiones es la buena? En un chat largo, esas respuestas se pierden al avanzar la conversación, y una semana después nadie sabe qué archivo se aprobó.

AssetCrew es una aplicación web local donde tú y tus agentes trabajan sobre los mismos assets. Todas las versiones están en una sola página, el chat con Claude Code, Codex, Antigravity u otra CLI de agente está al lado, y tus notas, elecciones y aprobaciones se quedan en el asset.

## Qué hace

**Menciona un asset, o varios, en el chat.** Pulsa `@` en cualquier concepto, animación, sonido, mapa o elemento de UI. El agente recibe las rutas de los archivos, el estado de revisión, tu nota y una imagen cuando la hay. Si es una opción de concepto o una animación, recibe también la versión exacta que estabas viendo. Menciona dos y pide algo que necesite ambos: "dibuja a Fennick montado en Thornhound". Sin rutas que pegar y sin "el segundo de ayer".

<img src="docs/screenshots/chat.webp" width="100%" alt="Dos opciones dibujadas por el agente de un zorro arquero montado en un lobo de sombra, una de ellas aprobada, y un mensaje posterior que menciona dos assets">

**Revisa lo que solo una persona puede juzgar.** Reproduce dos versiones de una animación lado a lado, sincronizadas. Superpón una animación a su concepto, o haz que ambos se alternen, para ver qué perdió el diseño. Mira las opciones de concepto una junto a otra, y una redibujada junto a la que devolviste. Escucha las tomas de un sonido una tras otra. Lo que midieron las herramientas, como los frames donde algo queda cortado, aparece junto al botón Approve (aprobar) y nunca decide por ti. Después, aprueba o devuelve el asset con una nota. La nota se queda en el asset hasta que apruebes una versión. `assetcrew redo` se la entrega a cualquier agente, y la nueva versión aparece junto a la que rechazaste.

<img src="docs/media/clip-overlay.webp" width="100%" alt="Una animación idle junto a su concepto, luego superpuesta a él y luego los dos alternándose">

**Empieza con skills y herramientas hechas para assets de juegos.** Vienen con el repo. [Instala las skills](#úsalo-desde-la-terminal-de-tu-agente) una vez y tu agente podrá usarlas en el chat y en tu terminal:

- [`concept-art`](plugins/concept-art/): personajes, enemigos, props, mapas y elementos de UI con el estilo de tu juego, con opciones A, B y C y hojas de vistas (turnaround)
- [`sprite-animation`](plugins/sprite-animation/): de una imagen de un personaje a frames transparentes de idle, caminata o ataque, con comprobaciones del deslizamiento de los pies, la unión del bucle y el halo del croma
- [`game-audio`](plugins/game-audio/): tomas de efectos de sonido, bucles de música y líneas de voz
- [`concept-match`](plugins/concept-match/): un agente enumera qué detalles del diseño conservó, cambió o perdió una animación
- [`spritesheet`](plugins/spritesheet/): atlas y datos para Phaser, PixiJS, Godot y Unity
- [`image-tools`](plugins/image-tools/): WebP, compresión PNG, cambio de tamaño y recorte de bordes

`concept-art`, `sprite-animation` y `game-audio` generan mediante API de pago con tu propia clave. Una imagen de concepto cuesta desde menos de un centavo de dólar hasta unos 0.07 USD; un clip de animación corto, entre unos 0.08 y 0.40 USD. Las demás son gratuitas y se ejecutan en local; `concept-match` usa tu agente.

**Lleva al juego solo archivos aprobados.** `assetcrew approved` los lista para tu script de importación, y `export-approved` empaqueta en sprite sheets solo las animaciones aprobadas. Los agentes tienen la instrucción de no aprobar nunca; ese clic es tuyo.

El estudio se ejecuta en tu equipo y no necesita ninguna cuenta. Los archivos nuevos del repo de tu juego los crea tu agente, no el estudio, que guarda el estado de revisión en su propia carpeta. No se sube nada, salvo que uses el chat o un generador que llame a una API en línea. Sin una CLI de agente, el chat queda vacío y el resto funciona.

## Cuatro juegos en el mismo estudio

Un tower defense, un deckbuilder en pixel art, un roguelite de tragamonedas y un RPG de acción en 3D, todos en desarrollo y todos revisados aquí.

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Titan Blood, Overcleave, Land of Twenty Shrines y One Sword Sect abiertos uno tras otro, cada uno con dos versiones comparadas o un clip 3D en reproducción"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Jefes de Titan Blood en tarjetas con su estado de revisión"><br><b>Titan Blood</b>: 83 personajes, torres y efectos</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Enemigos en pixel art de Overcleave agrupados por el lugar donde aparecen"><br><b>Overcleave</b>: enemigos agrupados por el lugar donde aparecen</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Unidades de Land of Twenty Shrines en tarjetas"><br><b>Land of Twenty Shrines</b>: unidades, leídas de las carpetas que el juego ya tenía</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="Un personaje de One Sword Sect con las etapas de concepto, modelo y animación"><br><b>One Sword Sect</b>: concepto, modelo 3D y clips en una sola página</td>
</tr>
</table>

Hay más imágenes y clips en la [galería](docs/showcase.md). Los juegos son de 2kages: juégalos o apúntate a una lista de deseados en [2kages.com](https://2kages.com/?utm_source=assetcrew&utm_medium=readme).

## Tres resultados de la demo

El juego de la demo, Lanternwood, se hizo con herramientas de IA. Cada prompt de abajo es la parte que describe el sujeto, copiada del `round.json` que está junto a la imagen. Delante va el prompt de estilo común del juego, y cada opción añade una línea propia.

<table>
<tr>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/fennick/concept/r1/B.webp" width="260" alt="Un zorro arquero con una capa de hojas de otoño y un farol en la punta de un arco de abedul">
<br><b>Fennick</b>, ronda 1, opción B
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/hollow-stag/concept/r1/A.webp" width="260" alt="Un ciervo de sombra viviente con una amplia cornamenta de la que cuelgan faroles apagados">
<br><b>The Hollow Stag</b>, ronda 1, opción A
</td>
<td width="33%" valign="top">
<img src="examples/lanternwood/asset-studio/entities/firefly-hive/concept/r1/A.webp" width="260" alt="Una torre hecha de un tocón hueco con ventanas redondas iluminadas y luciérnagas alrededor">
<br><b>Firefly Hive</b>, ronda 1, opción A
</td>
</tr>
<tr>
<td valign="top"><sub>Fennick, the Fox Archer: an anthropomorphic red fox ranger standing upright, in a hooded cloak made of layered autumn leaves, holding a pale birch longbow; quiver of arrows whose tips glow like fireflies; alert, clever expression, bushy tail.</sub></td>
<td valign="top"><sub>The Hollow Stag: a towering boss creature, a stag made of living shadow with enormous branching antlers hung with dead, unlit lanterns and cobwebs; a hollow ribcage with a faint violet ember inside; long thin legs; ancient and majestic, the lord of the Gloam.</sub></td>
<td valign="top"><sub>Firefly Hive: a defense tower made from a hollow tree stump with round windows, a swarm of glowing fireflies circling it, mushroom shelves on the side, a little wooden lookout platform on top.</sub></td>
</tr>
<tr>
<td valign="top"><sub>Option B: hood down showing large ears, a lantern hanging from the bow tip, a short cape, one arrow nocked.</sub></td>
<td valign="top"><sub>Option A: head lowered, antlers spreading wide like a dead tree canopy.</sub></td>
<td valign="top"><sub>Option A: short and wide stump, many small round windows glowing amber.</sub></td>
</tr>
<tr>
<td><sub>Modelo: <code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>Modelo: <code>gemini-nano-banana-2.1</code></sub></td>
<td><sub>Modelo: <code>gemini-nano-banana-2.1</code></sub></td>
</tr>
</table>

## Inicio rápido

Con un agente: pega el [prompt del principio](#assetcrew). A mano:

Necesitas Node.js 22 o posterior y pnpm. Funciona en macOS y Linux. En Windows las pruebas automáticas pasan, pero nadie lo ha usado a diario todavía; WSL es la opción segura.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

Abre <http://127.0.0.1:8790>. Lanternwood se abre con una revisión en curso: héroes aprobados, un ciclo de caminata cuya nueva versión te espera, un ataque devuelto con una nota y sonidos aún pendientes. La demo no necesita clave ni cuenta.

![Revisión de las opciones de concepto de un enemigo en la demo Lanternwood](docs/screenshots/review.webp)

## Pídeselo a tu agente

Una vez instalado, la mayor parte del trabajo se pide con una frase. Escríbela en el chat del estudio mencionando el asset (`@`), o en la terminal de tu agente.

| Quieres | Di |
|---|---|
| que se atiendan tus notas | Ejecuta `assetcrew redo` y haz una nueva versión de cada elemento. Dime primero el costo. |
| un personaje nuevo | Haz tres opciones de concepto de un gólem de musgo que lanza faroles. |
| una animación | Haz un ciclo de caminata a partir del concepto aprobado. Comprueba los pies y el bucle. |
| una revisión preparada | Mira todo lo que espera mi revisión, añade comprobaciones y dime qué abrir primero. |
| incorporar tu juego | Incorpora /path/to/my-game a AssetCrew. No muevas ningún archivo. |
| los archivos aprobados en el motor | Exporta todas las animaciones aprobadas como sprite sheets de Godot en art/. |

Mirar y aprobar sigue siendo cosa tuya. Cada guía empieza con un prompt más largo para pegar.

## Guías

Las guías enlazadas están en inglés.

| Guía | Qué cubre |
|---|---|
| [Primeros pasos](docs/guide/getting-started.md) | instalación, la pantalla, una primera revisión de la demo paso a paso |
| [Revisar assets](docs/guide/reviewing.md) | opciones, versiones, comparación, superposición, comprobaciones, notas, sonidos, mapas, UI |
| [Chatear con un agente](docs/guide/chat.md) | configurar una CLI, menciones con `@` y ejemplos, permisos |
| [Trabajar desde la terminal de un agente](docs/guide/agent-workflow.md) | skills, `assetcrew redo`, el ciclo de la nota a la nueva versión |
| [Generar assets](docs/guide/generating.md) | conceptos, animaciones y sonidos: recetas, claves, precios |
| [Exportar](docs/guide/exporting.md) | archivos aprobados hacia Phaser, PixiJS, Godot, Unity o tu propio script |
| [Incorporar tu propio juego](docs/guide/your-game.md) | un juego nuevo, o uno con sus propias carpetas |
| [Configuración y ayuda](docs/guide/settings-and-help.md) | configuración, acceso desde el teléfono, copias de seguridad, solución de problemas |

## Chatea con tu agente en el estudio

Un panel de chat ejecuta las CLI de agente instaladas en tu equipo, con tus propias cuentas. Escribe `@` para entregarle un asset al agente con sus rutas y su estado de revisión. Tu nota de revisión del asset va incluida.

El estudio encuentra por sí solo las CLI instaladas. En **Settings → Chat agents** puedes activarlas y desactivarlas, comprobarlas, cambiar el comando y añadir cualquier otra CLI compatible con el [Agent Client Protocol](https://agentclientprotocol.com).

| | Agentes |
|---|---|
| Probados con un chat real | Claude Code, Codex, Antigravity, Grok, OpenCode |
| En la lista, aún sin probar | Gemini, Cursor, Copilot, Qwen, Kimi, Goose, Kiro, Factory Droid, Auggie, Cline, Mistral Vibe, Amp |

Claude Code y Codex necesitan un pequeño adaptador, que la página de configuración instala por ti. [Paseo](https://paseo.sh) también funciona, para Claude (con varias cuentas), Codex y Antigravity. Inicia sesión en la CLI una vez desde una terminal antes de usarla aquí, y actualízala si la comprobación indica que no es compatible con el protocolo.

Si no eliges otro modo, las sesiones de Claude Code, Antigravity y OpenCode empiezan en uno que pregunta antes de actuar. Codex empieza en **Work in its folder** (trabajar en su carpeta): trabaja dentro de esa carpeta sin preguntar, y todo lo que esté fuera, incluido tu juego, se bloquea o se consulta antes. Las demás CLI empiezan en su propio modo predeterminado. Nunca se ofrecen modos de acceso total. Aun así, la configuración propia de una CLI puede permitirle actuar sin preguntar.

En [Chatear con un agente](docs/guide/chat.md) están la configuración, mensajes de ejemplo y lo que recibe el agente.

## Úsalo desde la terminal de tu agente

Instala la skill que le enseña a tu agente dónde va cada archivo. Usa una de estas opciones en el repo de tu juego.

Cualquier agente que lea skills:

```sh
npx skills add 2kages/assetcrew
```

Muestra seis skills: `assetcrew` es la que necesitas, y las demás generan, comparan o exportan assets. Añade `--skill assetcrew` para instalar solo esa.

Claude Code, desde su marketplace de plugins:

```
/plugin marketplace add 2kages/assetcrew
/plugin install assetcrew@assetcrew
```

El comando `assetcrew` viene de tu clon. Ejecuta esto en la carpeta de AssetCrew:

```sh
pnpm run link-cli        # puts `assetcrew` in ~/.local/bin
pnpm run install-skill   # optional: links the skills from the clone, so `git pull` updates them
```

`link-cli` te avisa si `~/.local/bin` no está en tu PATH. `install-skill` crea enlaces en `~/.claude/skills` y `~/.agents/skills`, y necesita que exista `~/.claude` o `~/.agents`.

Después, dentro del repo de tu juego:

```sh
assetcrew redo              # what you sent back, with the note and the file it is about
assetcrew project which     # project id, layout, server URL
assetcrew approved          # what the game may import; --json gives absolute paths
```

Los agentes empiezan por `assetcrew redo`. Guardan cada corrección como una nueva ronda, versión o candidato, nunca encima del archivo anterior. El elemento sale entonces de la lista y te espera en el estudio. Los agentes no aprueban.

Los mapas y los modelos 3D todavía no se pueden aprobar, así que `assetcrew approved` no los lista.

[Trabajar desde la terminal de un agente](docs/guide/agent-workflow.md) explica el ciclo paso a paso. Las reglas completas para agentes están en [docs/sync.md](docs/sync.md), y la API HTTP, en [docs/contract.md](docs/contract.md).

## Incorpora tu propio juego

Guarda los assets en `asset-studio/` dentro del repo del juego y la importación no necesitará configuración:

```
asset-studio/
  entities/<id>/entity.json                 {kind, names{en,vi}, group?, level?, fields{}}
  entities/<id>/concept/r<N>/<KEY>.png      concept round N, options A/B/C  (+ round.json: prompt, model, cost)
  entities/<id>/anim/<slot>/v<NN>/0001.png  frames, or one .mp4 / .webm / .glb  (+ meta.json: fps, anchor, model, cost)
  entities/<id>/model/<name>.glb
  audio/<sound|music|voice>/<id>/v<NN>/<take>.ogg
  maps/<id>.png
  ui/<group>/<name>.png  ·  ui/tokens.json  ·  design/design-system.yaml
```

En el selector de proyectos elige **Import game** (importar juego), selecciona la carpeta y luego pulsa **Check** (comprobar) e **Import** (importar). Para comprobar una carpeta desde una terminal:

```sh
assetcrew import scan /path/to/my-game
```

Un juego con otra estructura se añade como borrador, y un agente escribe la correspondencia entre tus carpetas y el estudio. Tus archivos no se mueven. [Incorporar tu propio juego](docs/guide/your-game.md) explica cada paso, y [docs/import.md](docs/import.md), las reglas exactas. [`examples/lanternwood`](examples/lanternwood) es un ejemplo completo de la estructura estándar.

Los juegos grandes se mantienen ordenados por categoría, funcionalidad y etiquetas, con un Inbox (bandeja de entrada) para lo nuevo. Consulta [docs/organize.md](docs/organize.md).

<img src="docs/screenshots/organize.webp" width="720" alt="Elementos de UI del juego agrupados por categoría y funcionalidad, con etiquetas y un Inbox">

## Plugins

Un plugin añade herramientas que se ejecutan sobre un asset, skills de agente o un adaptador para un juego con formatos de archivo propios. Estos vienen con el repo:

| Plugin | Qué añade |
|---|---|
| [`concept-art`](plugins/concept-art/) | skill: rondas de conceptos, refinamientos, hojas de vistas (turnaround), mapas y elementos de UI con el estilo del juego |
| [`game-audio`](plugins/game-audio/) | skill: tomas de efectos de sonido, bucles de música y líneas de voz |
| [`sprite-animation`](plugins/sprite-animation/) | skill: de una imagen de un personaje, o de tu propio clip, a frames transparentes, con comprobaciones del deslizamiento de los pies, la unión del bucle y el halo del croma |
| [`concept-match`](plugins/concept-match/) | skill: compara una animación con su concepto; las diferencias aparecen junto a Approve |
| [`spritesheet`](plugins/spritesheet/) | herramienta y skill: de frames a un atlas con datos para Phaser 3, PixiJS, Godot 4, Unity o una cuadrícula simple |
| [`image-tools`](plugins/image-tools/) | herramientas: WebP, compresión PNG, cambio de tamaño y recorte de bordes |

`concept-art`, `game-audio` y `sprite-animation` pueden llamar a API de pago con tu clave. Sus README indican los precios, y `--dry-run` muestra la solicitud y una estimación sin enviarla.

Ejecuta una herramienta desde la página **Tools** (herramientas), o desde una terminal mientras el estudio está en marcha:

```sh
assetcrew tool ls
assetcrew tool run spritesheet/export-sprite-sheet --project lanternwood --entity bramble --slot attack
```

Exporta todas las animaciones aprobadas de una vez, desde la carpeta de AssetCrew:

```sh
node plugins/spritesheet/scripts/export-approved.mjs --project lanternwood --engine phaser --out /path/to/my-game/anim
```

Añade los tuyos con **Settings → Plugins → Add folder** (añadir carpeta). Los plugins se ejecutan con los permisos de tu usuario, así que lee el código de cada uno antes de añadirlo. [docs/plugins.md](docs/plugins.md) muestra cómo escribir uno a partir de tres archivos pequeños.

## Requisitos

El estudio en sí necesita las dos primeras filas.

| | Necesario para | Notas |
|---|---|---|
| Node.js 22+ | todo | el script de exportación de `spritesheet` necesita 22.18+ |
| pnpm 8+ | todo | un pnpm más reciente cambia a la versión fijada en `package.json` |
| Python 3.9+ | `concept-art`, `concept-match`, `game-audio`, `sprite-animation` | `concept-art` y `game-audio` usan solo la biblioteca estándar |
| `numpy`, `pillow` | `sprite-animation`, `concept-match` | `python3 -m pip install numpy pillow`; `scipy` es opcional |
| ffmpeg | `game-audio`, `sprite-animation` | `brew install ffmpeg` o `apt install ffmpeg` |
| pngquant | la herramienta de compresión PNG | opcional |
| `RUNWARE_API_KEY` | generar imágenes, video y audio | las claves de OpenAI y Gemini también sirven para `concept-art`, pero esas dos no se han probado con llamadas reales |
| una CLI de agente, o [Paseo](https://paseo.sh) | el panel de chat | opcional |

Pon las claves en variables de entorno, o guárdalas en **Settings → Plugins**.

## Configuración

Todas las variables son opcionales. Estas son las más comunes; [Configuración y ayuda](docs/guide/settings-and-help.md) las enumera todas.

| Variable | Valor predeterminado | Para qué sirve |
|---|---|---|
| `PORT` | `8790` | puerto del estudio; la CLI también lo lee |
| `ASSETCREW_DATA` | `.data` | estado de revisión, sandboxes, cachés |
| `ASSETCREW_PLUGIN_DIRS` | | carpetas de plugins adicionales, separadas como en `PATH` |
| `ASSETCREW_WEEK_BUDGET` | sin límite | importe semanal en USD con el que se compara el gasto mostrado; no detiene a ningún generador |

El gasto es la suma de los archivos `costs*.jsonl` del repo del juego. Los escriben los plugins generadores incluidos.

## Seguridad

El servidor escucha en `127.0.0.1`. Considera local una solicitud cuando la conexión viene de este equipo, el `Host` es localhost y no hay ninguna cabecera de proxy. Otros sitios web no pueden hacerle solicitudes.

Para revisar desde otro dispositivo, pon una clave en `~/.config/assetcrew/key`, ejecuta delante un proxy HTTP como `tailscale serve` o un túnel de Cloudflare, y abre `/?key=<key>` una vez. Nunca uses un reenvío TCP directo como `ssh -R`: hace que una solicitud remota parezca local.

[SECURITY.md](SECURITY.md) trata los archivos del juego, los plugins, los agentes y cómo informar de una vulnerabilidad.

## Cómo funciona

```
 game repo                        AssetCrew                              you
 ─────────                        ─────────                              ───
 asset-studio/… or own layout ──▶ adapter reads the files          ──▶ web UI
                                  .data/<project>/                 ◀── picks, approvals, notes
        ▲                          overlay.json + events.jsonl
        │ new versions            assetcrew redo ──────────────────▶ your agent
        └──────────────────────────────────────────────────────────────┘
                                  assetcrew approved ──────────────▶ your game's import script
```

- `apps/server` es la API en Node y Hono: el adaptador `native`, el estado de revisión, el servicio de archivos, el puente del chat y el cargador de plugins.
- `apps/web` es la UI en React, en inglés y vietnamita. También funciona en un teléfono.
- `packages/` contiene la CLI, los tipos compartidos y el SDK de plugins.
- `skills/assetcrew` es la skill que instalan los agentes.

Los tipos de entidad, los slots de animación y las etapas son datos en `project.yaml`, así que el mismo estudio sirve para distintos tipos de juegos.

Borra `.data/lanternwood` y reinicia para devolver la demo a su estado inicial.

## Contribuir

Los informes de errores, los plugins y los pull requests son bienvenidos. [CONTRIBUTING.md](CONTRIBUTING.md) explica la preparación del entorno y cómo se incorpora un cambio. Si revisas tu propio juego con AssetCrew, hay un formulario de issue para [mostrarlo](https://github.com/2kages/assetcrew/issues/new/choose).

## Licencia

El código está bajo la [licencia MIT](LICENSE). Los assets de la demo en `examples/lanternwood` son [CC0 1.0](examples/lanternwood/LICENSE). Los cuatro juegos de la galería no forman parte de este repo: sus nombres y su arte pertenecen a su propietario y ninguna de las dos licencias los cubre.

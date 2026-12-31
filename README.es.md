[English](README.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español**

<p align="center">
  <img src="docs/media/banner.webp" width="100%" alt="AssetCrew, la mesa de revisión para el arte, las animaciones y el sonido de juegos que crean los agentes de IA. Un zorro arquero aparece enmarcado y aprobado, un caballero de musgo se menciona con @ y un lobo de sombra se devuelve con la nota: los pies se deslizan">
</p>

<p align="center">
  <b>Señala un asset. Dile a tu agente qué cambiar. Lleva al juego solo lo que hayas aprobado.</b><br>
  Una aplicación web local para ti y Claude Code, Codex, Antigravity u otra CLI de agente. Gratuita y de código abierto.<br>
  La demo no necesita cuenta ni clave de API.
</p>

<p align="center">
  <a href="https://assetcrew.2kages.com/"><b>Prueba la demo en línea</b></a> ·
  <a href="#inicio-rápido">Inicio rápido</a> ·
  <a href="#qué-hace">Qué hace</a> ·
  <a href="#cuatro-juegos-en-el-mismo-estudio">Juegos</a> ·
  <a href="#pídeselo-a-tu-agente">Qué decir</a> ·
  <a href="#guías">Guías</a> ·
  <a href="#limitaciones-conocidas">Limitaciones conocidas</a>
</p>

<img src="docs/media/assetcrew.webp" width="100%" alt="Dos versiones de la caminata de un lobo se reproducen lado a lado. Después se ve cómo se llegó ahí: la caminata se menciona en el chat con una queja, el agente la corrige, la nueva versión aparece junto a la anterior y se aprueba">

<p align="center">
  Una sesión real: un solo mensaje, <i>"Los pies se deslizan. Apoya bien cada pata."</i><br>
  La nueva versión estaba lista unos siete minutos y medio después. El agente reparó los frames que ya tenía, así que no se generó ni se pagó nada.
</p>

<p align="center">
  Hecho para nuestros propios juegos: juega a <a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme"><b>Overcleave</b></a> en tu navegador,
  descarga <b>Titan Blood</b> en la <a href="https://apps.apple.com/app/titan-blood-td/id6829691445">App Store</a> o en <a href="https://play.google.com/store/apps/details?id=com.titanbloodtd.game">Google Play</a>,<br>
  o <a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list"><b>apúntate a la lista de deseados</b></a> de One Sword Sect y Land of Twenty Shrines.
</p>

## Inicio rápido

**Deja que lo haga tu agente.** Pega esto en Claude Code, Codex, Antigravity o cualquier agente que pueda ejecutar comandos. Tú solo miras y apruebas.

```text
Set up AssetCrew for me: https://github.com/2kages/assetcrew
Clone it, read docs/guide/getting-started.md and follow the prompt at its top:
install it, link the `assetcrew` command and the skills, start the studio in the
background, and check that it answers.
Then ask me for the folder of my game and bring it in as docs/guide/your-game.md
says. Do not move or rename anything in my game, do not approve anything, and ask
before you spend money.
At the end give me the address and tell me what to look at first.
```

**O a mano.** Necesitas Node.js 22 o posterior y pnpm.

```sh
git clone https://github.com/2kages/assetcrew.git
cd assetcrew
pnpm install
pnpm start
```

Abre <http://127.0.0.1:8790>. El juego de la demo, Lanternwood, se abre con una revisión en curso: héroes aprobados, un ciclo de caminata cuya nueva versión te espera, un ataque devuelto con una nota y sonidos aún pendientes.

## Qué hace

Los agentes crean arte para juegos más rápido de lo que nadie puede revisarlo. Juzgarlo sigue siendo trabajo de una persona: ¿se deslizan los pies?, ¿encaja este jefe en este juego?, ¿cuál de las diez versiones es la buena? En un chat largo, esas respuestas se pierden al avanzar la conversación. AssetCrew mantiene todas las versiones en una sola página, con el chat al lado y tus notas y aprobaciones en el propio asset.

### Menciona un asset, o varios, en el chat

Pulsa `@` en cualquier concepto, animación, sonido, mapa o elemento de UI. El agente recibe las rutas de los archivos, el estado de revisión, tu nota y una imagen cuando la hay. Menciona dos y pide algo que necesite ambos.

<img src="docs/screenshots/chat.webp" width="100%" alt="Dos opciones dibujadas por el agente de un zorro arquero montado en un lobo de sombra, una de ellas aprobada, y un mensaje posterior que menciona dos assets">

<p align="center"><i>"Dibuja a Fennick montado en Thornhound. 2 opciones."</i> Un mensaje, dos imágenes, 2 minutos y 10 segundos, 0.14 USD. <a href="docs/guide/chat.md">Cómo funciona el chat</a></p>

### Ve qué falla en un movimiento

Reprodúcelo a un cuarto de velocidad, avanza frame a frame y activa la imagen fantasma del frame anterior y del siguiente. La línea muestra dónde deberían apoyarse los pies. Lo que midieron las herramientas aparece junto a Approve (aprobar) y nunca decide por ti.

<img src="docs/media/clip-player.webp" width="100%" alt="Un ciclo de caminata a un cuarto de velocidad, con el frame anterior en rojo y el siguiente en cian, y luego una línea bajo los pies">

### Superponlo a su concepto

Dos versiones se reproducen sincronizadas: lado a lado, una sobre otra o alternándose. Haz lo mismo con el concepto para ver qué perdió el diseño por el camino.

<img src="docs/media/clip-overlay.webp" width="100%" alt="Una animación idle junto a su concepto, luego superpuesta a él y luego los dos alternándose">

<p align="center"><a href="docs/guide/reviewing.md">Todo lo que puedes comprobar, y cómo</a></p>

### Colócalo en tu mapa

Un personaje que se ve bien sobre un fondo de cuadros puede perderse en la escena. Ponlo en uno de tus mapas, arrástralo a su sitio, ajusta su tamaño y coloca otro a su lado.

<img src="docs/media/clip-on-a-map.webp" width="100%" alt="El zorro arquero se arrastra por un sendero del bosque en un mapa pintado y luego se coloca cerca un lobo de sombra">

### Devuélvelo, o llévalo al juego

La nota se queda en el asset hasta que apruebes una versión. `assetcrew redo` se la entrega a cualquier agente, y la nueva versión aparece junto a la que rechazaste. `assetcrew approved` lista los archivos aprobados para tu script de importación. Los agentes tienen la instrucción de no aprobar nunca; ese clic es tuyo.

### Empieza con skills hechas para assets de juegos

Vienen con el repo y funcionan en el chat y en la terminal de tu agente.

| Skill | Qué obtienes | Costo |
|---|---|---|
| [`concept-art`](plugins/concept-art/) | personajes, enemigos, props, mapas y elementos de UI con el estilo de tu juego, en opciones A, B y C | desde menos de un centavo de dólar hasta unos 0.07 USD por imagen, o [nada](docs/guide/generating.md#no-api-key) con imágenes de otra herramienta |
| [`sprite-animation`](plugins/sprite-animation/) | de una imagen de un personaje a frames transparentes de idle, caminata o ataque, con comprobaciones del deslizamiento de los pies, la unión del bucle y el halo del croma | entre unos 0.08 y 0.40 USD por clip, o nada con tu propio clip |
| [`game-audio`](plugins/game-audio/) | tomas de efectos de sonido, bucles de música y líneas de voz | API de pago, o nada con tus propias grabaciones |
| [`concept-match`](plugins/concept-match/) | qué detalles del diseño conservó, cambió o perdió una animación | usa tu agente |
| [`spritesheet`](plugins/spritesheet/) | atlas y datos para Phaser, PixiJS, Godot y Unity | gratis, en local |
| [`image-tools`](plugins/image-tools/) | WebP, compresión PNG, cambio de tamaño y recorte de bordes | gratis, en local |

Las llamadas de pago usan tu propia clave, y `--dry-run` muestra antes la solicitud y una estimación. ¿Ya usas otro generador? Con un solo prompt puedes [traer sus resultados](docs/guide/generating.md#bring-output-from-another-generator) para revisarlos.

### Mira el ciclo completo, con sonido

https://github.com/user-attachments/assets/cfc41045-c9d8-4f86-8007-0122cbfffde2

<p align="center">49 segundos de sesiones reales de Claude Code, con la escritura acelerada y las esperas cortadas. La música es el tema del juego de la demo. <a href="docs/media/assetcrew.mp4">El archivo</a></p>

## Cuatro juegos en el mismo estudio

Un tower defense, un deckbuilder en pixel art, un roguelite de tragamonedas y un RPG de acción en 3D, todos revisados aquí.

<a href="docs/media/games.mp4"><img src="docs/media/games.webp" width="100%" alt="Titan Blood, Overcleave, Land of Twenty Shrines y One Sword Sect abiertos uno tras otro, cada uno con dos versiones comparadas o un clip 3D en reproducción"></a>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-titan-blood-bosses.webp" width="100%" alt="Jefes de Titan Blood en tarjetas con su estado de revisión"><br><b><a href="https://apps.apple.com/app/titan-blood-td/id6829691445">Titan Blood</a></b>: 83 personajes, torres y efectos</td>
<td width="50%" valign="top"><img src="docs/screenshots/showcase-overcleave-enemies.webp" width="100%" alt="Enemigos en pixel art de Overcleave agrupados por el lugar donde aparecen"><br><b><a href="https://overcleave.vizshots.dev/?utm_source=assetcrew&amp;utm_medium=readme">Overcleave</a></b>: enemigos agrupados por el lugar donde aparecen</td>
</tr>
<tr>
<td valign="top"><img src="docs/screenshots/showcase-twenty-shrines-units.webp" width="100%" alt="Unidades de Land of Twenty Shrines en tarjetas"><br><b><a href="https://firstgame.lab.kiennt.com/?utm_source=assetcrew&amp;utm_medium=readme">Land of Twenty Shrines</a></b>: unidades, leídas de las carpetas que el juego ya tenía</td>
<td valign="top"><img src="docs/screenshots/showcase-one-sword-sect.webp" width="100%" alt="Un personaje de One Sword Sect con las etapas de concepto, modelo y animación"><br><b><a href="https://2kages.com/?utm_source=assetcrew&amp;utm_medium=readme#list">One Sword Sect</a></b>: concepto, modelo 3D y clips en una sola página</td>
</tr>
</table>

Hay más imágenes y clips en la [galería](docs/showcase.md). Los juegos son de [2kages](https://2kages.com/?utm_source=assetcrew&utm_medium=readme).

## Tres resultados de la demo

Hechos con `concept-art` y el modelo `gemini-nano-banana-2.1`. El texto es la parte de cada prompt que describe el sujeto, copiada del `round.json` que está junto a la imagen; delante va el prompt de estilo común del juego.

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
</table>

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

## Úsalo desde la terminal de tu agente

Ejecuta una de estas opciones en el repo de tu juego. Instala la skill que le enseña a tu agente dónde va cada archivo.

```sh
npx skills add 2kages/assetcrew                 # cualquier agente que lea skills
```

```
/plugin marketplace add 2kages/assetcrew        # Claude Code
/plugin install assetcrew@assetcrew
```

El comando `assetcrew` viene de tu clon: ejecuta allí `pnpm run link-cli` una vez. Después, dentro del repo de tu juego:

```sh
assetcrew redo              # lo que devolviste, con la nota y el archivo al que se refiere
assetcrew approved          # lo que el juego puede importar; --json da rutas absolutas
```

Cada corrección se guarda como una nueva ronda o versión, nunca encima del archivo anterior. [Trabajar desde la terminal de un agente](docs/guide/agent-workflow.md) explica el ciclo paso a paso.

## Incorpora tu propio juego

En el selector de proyectos elige **Import game** (importar juego) y selecciona la carpeta. Un juego que guarda sus assets en `asset-studio/` no necesita configuración. Para cualquier otra estructura, un agente escribe la correspondencia entre tus carpetas y el estudio, y tus archivos no se mueven. [Incorporar tu propio juego](docs/guide/your-game.md) explica cada paso y la estructura estándar; [`examples/lanternwood`](examples/lanternwood) es un ejemplo completo.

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

El estudio se ejecuta en tu equipo, responde solo en `127.0.0.1` y guarda el estado de revisión en su propia carpeta. Los archivos nuevos de tu juego los crea tu agente, no el estudio. No se sube nada, salvo que uses el chat o un generador que llame a una API en línea.

Referencia: [configuración, claves y variables de entorno](docs/guide/settings-and-help.md) · [qué necesitan las skills](docs/guide/generating.md#before-you-start) · [escribir un plugin](docs/plugins.md) · [reglas para agentes](docs/sync.md) · [API HTTP](docs/contract.md) · [seguridad](SECURITY.md)

## Limitaciones conocidas

- **Agentes en el chat.** Probados con un chat real: Claude Code, Codex, Antigravity, Grok y OpenCode. En la lista, aún sin probar: Gemini, Cursor, Copilot, Qwen, Kimi, Goose, Kiro, Factory Droid, Auggie, Cline, Mistral Vibe y Amp.
- **Generadores.** Solo se ha probado Runware con llamadas reales. `concept-art` admite claves de OpenAI y Gemini, pero no se han probado con llamadas reales.
- **Windows.** Las pruebas automáticas pasan, pero nadie lo ha usado a diario todavía. WSL es la opción segura.
- **Los mapas** tienen un solo archivo actual, sin versiones que comparar. **Los modelos 3D** todavía no se pueden aprobar.
- **Las comprobaciones miden, no juzgan.** Mira tú las caras, las manos y el movimiento.

## Contribuir

Los informes de errores, los plugins y los pull requests son bienvenidos. [CONTRIBUTING.md](CONTRIBUTING.md) explica la preparación del entorno y cómo se incorpora un cambio. Si revisas tu propio juego con AssetCrew, hay un formulario de issue para [mostrarlo](https://github.com/2kages/assetcrew/issues/new/choose).

## Licencia

El código está bajo la [licencia MIT](LICENSE). Los assets de la demo en `examples/lanternwood` son [CC0 1.0](examples/lanternwood/LICENSE). Los cuatro juegos de la galería no forman parte de este repo: sus nombres y su arte pertenecen a su propietario y ninguna de las dos licencias los cubre.

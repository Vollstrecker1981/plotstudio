# PlotStudio

**El estudio de corte para máquinas Silhouette en Linux y Mac, y para probar en Windows.** Diseña, revisa, corta y, si quieres, deja que un asistente de IA te ayude. Libre y de código abierto, en español, inglés, alemán y francés.

[English](README.md) · [Deutsch](README.de.md) · [Français](README.fr.md)

## Descargar

| Linux | Mac | Windows |
|---|---|---|
| [**AppImage**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-x86_64.AppImage), todos los sistemas | [**Apple silicon (chip M)**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-mac-apple-silicon.dmg) | [**Versión de prueba**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-windows.exe) |
| [**.deb**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-amd64.deb), Debian, Ubuntu, Mint | [**Intel**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-mac-intel.dmg) | |

Primer inicio: [Linux](#instalar) · [Mac](#mac-nuevo) · [Windows](#windows-versión-de-prueba). Las versiones anteriores están en la [página de versiones](../../releases).

![Diseñar](docs/img/en/design.jpg)

> **Versión 0.24.0.** Hasta la 0.1.6 el programa se llamaba “Klinge”. Probado en una Cameo 4 real: corte por USB y Bluetooth, cortes de prueba, dibujo con bolígrafo, varios colores, sobrantes, adhesivos impresos con marcas de registro, pausa y cancelación, y control por un asistente de IA. Todavía sin confirmar en ella: las funciones para camisetas con vinilo y prensa reales, la sublimación, las cajas impresas, las guirnaldas, los rompecabezas, las tarjetas, las plantillas para strass, el cambio entre bolígrafo y cuchilla, y el plegado de las cajas en cartulina real. Haz un corte de prueba en un sobrante con cada material nuevo y quédate junto a la máquina. Tus comentarios son muy bienvenidos.

## PlotStudio en vídeo

[![Conoce PlotStudio: lo más importante en poco más de un minuto](https://i.ytimg.com/vi/VTfmuTpo834/maxresdefault.jpg)](https://www.youtube.com/watch?v=VTfmuTpo834)

**[Conoce PlotStudio: lo más importante en poco más de un minuto](https://www.youtube.com/watch?v=VTfmuTpo834)**

Por temas, un minuto cada uno:

| [![Tu imagen en una camiseta oscura](https://i.ytimg.com/vi/iTKNPs4d1Y0/maxresdefault.jpg)](https://www.youtube.com/watch?v=iTKNPs4d1Y0) | [![Tus propios adhesivos](https://i.ytimg.com/vi/uahxPxLw1ME/maxresdefault.jpg)](https://www.youtube.com/watch?v=uahxPxLw1ME) | [![Plantilla de strass](https://i.ytimg.com/vi/p-s56y5rmM8/maxresdefault.jpg)](https://www.youtube.com/watch?v=p-s56y5rmM8) |
|:-:|:-:|:-:|
| [Tu imagen en una camiseta oscura](https://www.youtube.com/watch?v=iTKNPs4d1Y0) | [Tus propios adhesivos](https://www.youtube.com/watch?v=uahxPxLw1ME) | [Plantilla de strass](https://www.youtube.com/watch?v=p-s56y5rmM8) |

Nuevo: [Siete maneras de diseñar tu camiseta](https://www.youtube.com/watch?v=J8s--nrKCGc), en dos minutos (en inglés).

Los vídeos están en inglés. Encuéntralos en el [canal de YouTube](https://www.youtube.com/@PlotStudio-software).

## Qué puede hacer PlotStudio

| | |
|---|---|
| **Proyectos** | Página de inicio con vistas previas y varios proyectos en pestañas, cada uno con su propio historial para deshacer. Todo se guarda solo |
| **Diseño** | Texto con todas las fuentes instaladas (las letras manuscritas se sueldan solas, texto en arco, en onda, en círculo o sobre cualquier línea), formas, pluma, edición de puntos, puntos que se ajustan a los trayectos cercanos, soldar, restar, contornos desplazados, alineación y guías magnéticas. Arrastra hacia la derecha para seleccionar lo que queda entero dentro, o hacia la izquierda para todo lo que toques. Unidades en mm, cm o pulgadas, y la base de corte en tu color. Las letras sueltas se pueden mover, ampliar, girar y colorear, y el texto sigue siendo editable. Un botón muestra el diseño como vinilo, también con brillantina, con la línea de corte encima |
| **Camisetas** | Dieciocho plantillas, de la despedida de soltera al club de fútbol: cambia el texto, el motivo y los colores y mira el diseño en tamaño real sobre la camiseta. Los nombres y números de todo un equipo salen de una lista, también en vinilo en rollo sin base de corte. Los vinilos superpuestos se pueden recortar para que la camiseta quede suave, y unas instrucciones te guían al prensar. También sirven las imágenes impresas: PlotStudio quita un fondo de un solo color, tú lo corriges con un clic, y con vinilo textil blanco para sublimación se pueden aplicar en camisetas oscuras |
| **Motivos** | Unos 1450 motivos que se buscan en inglés y en alemán, en uno o varios colores. También puedes usarlos en cosas que vendas. Guarda motivos propios con su tamaño, sus colores y sus piedras, y úsalos en cada proyecto |
| **Adhesivos** | Arrastra tus propias imágenes, todas las que quieras, y recibe una hoja lista para imprimir y cortar. PlotStudio quita un fondo liso, dibuja la línea de corte alrededor de las imágenes y las gira para ahorrar papel. Una imagen con muchos motivos se separa en partes, también desde un PDF. Elige el tamaño, el borde blanco y cuántos de cada uno, o llena la hoja. En los adhesivos redondos y cuadrados eliges el encuadre con el mouse. Se cortan para despegar, o del todo, como piezas sueltas. También sirven los dibujos SVG, igual que para cartas y rompecabezas |
| **Etiquetas y carteles** | Escribe una lista, elige los motivos y recibe una hoja para imprimir y cortar, en color o para impresoras en blanco y negro. 94 motivos, desde una etiqueta sencilla con agujero hasta etiquetas para frascos, botellas, macetas y huertos, cada una en la cantidad que quieras. O llena un proyecto propio a partir de una lista |
| **Guirnaldas** | Escribe un texto y cuélgalo: letras sueltas o banderines con letras para pegar, con agujeros o una solapa para el cordel. Todo se coloca para que cuelgue derecho, hasta los puntos de una Ä se quedan en su sitio, y las piezas se reparten en hojas por color. La idea viene de [Snip & String](https://snip-and-string.com/), un generador de guirnaldas para el navegador |
| **Cajas** | Dieciséis tipos para plegar: caja con solapas, con tapa, con techo y asa, caja bolso sin pegamento, caja almohada, caja explosiva, poligonal, con cajón, redonda, casita, pirámide, canasta, tarjetero, con lazo, caja corazón y bolsa de regalo. Escribe las medidas, agrega una ventana y las piezas quedan en la hoja con sus líneas de corte y de pliegue. Si quieres, imprime en ellas un patrón y un nombre |
| **Rompecabezas** | Rectángulo, círculo, corazón o cualquiera de los motivos, con encajes clásicos, divertidos o angulosos. Usa una foto tuya con imprimir y cortar, agrega un marco o una segunda capa. Cada línea se corta una sola vez, y los rompecabezas grandes se reparten en varias hojas |
| **Strass** | Convierte textos, formas y líneas en plantillas para piedras termoadhesivas: una fila, relleno o por el contorno, en cinco tamaños o con cualquier diámetro en mm. Las piedras pueden tener colores, todas juntas o una a una. PlotStudio cuenta las piedras y el texto sigue siendo editable. Las piedras que tienes en casa se guardan con nombre, tamaño y color. Puedes colocar, mover y borrar piedras una a una, también de varios tamaños en una misma plantilla. La lista de compra por tamaño y color se guarda como PDF, y las piedras se pueden convertir en círculos normales. Una pequeña hoja de prueba encuentra el agujero adecuado para tus piedras. Aún sin probar con lámina para plantillas real |
| **Tarjetas** | Cartas de juego, juegos de memoria, tarjetas de presentación o medidas propias a partir de tus imágenes, con esquinas redondeadas y una hoja lista para imprimir con marcas de registro. Si quieres, con reverso, igual para todas o uno por tarjeta. Una hoja de medición corrige la impresora que no alinea las dos caras |
| **Plantillas para pintar** | Los puentes sujetan el interior de la a, la e y la o, con un solo interruptor |
| **Importar** | SVG, DXF, PDF, PNG, JPG y proyectos de Silhouette Studio (`.studio3`, excepto los protegidos), con sus pliegues discontinuos, sus agujeros y sus líneas que no se cortan. El texto de un SVG sigue siendo texto que puedes editar. Un PDF conserva su tamaño real, y si tiene varias páginas eliges una. Las imágenes se vectorizan como forma, como borde exterior o con una capa por color de vinilo. Desde Inkscape, una entrada del menú Extensiones envía el dibujo o la selección directamente a PlotStudio (se instala en Ajustes, General) Un archivo de bordado (DST) trae la primera costura de un aplique como línea de corte y el bordado como guía, y el corte puede ser más pequeño o más grande que la costura. |
| **Varios colores** | Corta color por color, con cruces de alineación iguales en cada vinilo para superponerlos con exactitud |
| **Ahorrar material** | Muestra dónde está el sobrante: dibújalo sobre la base de corte, deja que la máquina vaya a sus esquinas con la cuchilla levantada o fotografía la base con el teléfono: escanea un código QR y la imagen llega a PlotStudio, que encuentra los sobrantes, también los torcidos. Además, puedes crear cuadrículas, llenar la hoja y acomodar las piezas según su forma real, con la separación que elijas. Una hoja puede ser un poco más grande que la base de corte |
| **Cortar** | 19 materiales con valores iniciales, puedes guardar los valores que funcionan y crear materiales propios, marco de depilado y cortes de ayuda, perforación, varias pasadas, marcas de registro para imprimir y cortar |
| **Diseños grandes** | Los vinilos de pared y rótulos más anchos que la base de corte se dividen en varias hojas, con las uniones en los espacios vacíos cuando es posible |
| **Escribir y dibujar** | Con un bolígrafo en la máquina: siete fuentes de una sola línea para tarjetas y sobres, y formas coloreadas con líneas, líneas cruzadas o anillos. Dibujar y cortar van en un mismo trabajo |
| **Adhesivos impresos** | Carga una imagen: PlotStudio dibuja la línea de corte alrededor, imprime marcas de registro y corta siguiéndolas. Si tu impresora reduce la página, mídela una vez y todos los cortes coincidirán. En la sublimación, la impresión y el corte se ponen en espejo juntos. La hoja de impresión también se guarda como PDF en tamaño real, con su reverso, para imprimirla en otro sitio |
| **Códigos QR** | Para enlaces o tu red wifi, listos para cortar |
| **Retocar** | Vuelve a cortar piezas sueltas, calibra una vez la posición en la base de corte y tu impresora |
| **Evitar errores** | Una revisión antes de cada corte con arreglos de un clic: espejo olvidado, diseños fuera del material, superposiciones, líneas dobles, piezas demasiado pequeñas |
| **Corte de prueba** | Un cuadrado, o una comparación de muchos ajustes. Haz clic en el mejor cuadrado y PlotStudio toma sus valores |
| **Vista previa** | El recorrido real de la cuchilla como animación, con el tiempo estimado |
| **IA (MCP)** | Un asistente trabaja en vivo en el mismo diseño. La cuchilla solo se mueve después de que lo confirmes en la ventana |

![Camisetas](docs/img/en/shirts.jpg)

![Cajas](docs/img/en/boxes.jpg)

![Guirnaldas](docs/img/en/banner.jpg)

![Rompecabezas](docs/img/en/puzzle.jpg)

![Strass](docs/img/en/stones.jpg)

![Tarjetas](docs/img/en/cards.jpg)

![Adhesivos](docs/img/en/stickers.jpg)

![Etiquetas y carteles](docs/img/en/labels.jpg)

![Cortar](docs/img/en/cut.jpg)

![Dibujo con bolígrafo de un edificio en esquina](docs/img/pen-drawing.jpg)

*Dibujado con bolígrafo en una Cameo 4, desde una Mac con Intel por Bluetooth. Dibujo y foto: Muted-Ad-6499 en Reddit, con su permiso.*

## Instalar

Los archivos están [al principio de esta página](#descargar). Para Mac y Windows, mira [más abajo](#mac-nuevo). En Linux, usa la AppImage si no sabes cuál elegir.

**AppImage:** haz ejecutable el archivo (clic derecho, Propiedades) e inícialo. Para que PlotStudio llegue a la máquina por USB, ejecuta esto una vez y vuelve a conectar el cable USB:

```bash
echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="0b4d|3844", TAG+="uaccess", MODE="0660", GROUP="lp"' | sudo tee /etc/udev/rules.d/70-plotstudio.rules && sudo udevadm control --reload && sudo udevadm trigger
```

**`.deb`:** instálalo e inícialo; el acceso por USB ya queda configurado.

### Mac (nuevo)

Usa el `.dmg` con `apple-silicon` para una Mac con chip M, o `intel` para una más antigua. Necesitas macOS 13 o posterior. Abre el archivo y arrastra PlotStudio a Aplicaciones.

**PlotStudio no está firmado ni revisado por Apple**, porque para eso hace falta una cuenta de desarrollador de pago. Por eso tu Mac rechaza el primer inicio. Para permitirlo una vez:

1. Inicia PlotStudio y cierra el aviso con **Listo**, no con “Trasladar al basurero”.
2. Abre **Configuración del Sistema, Privacidad y seguridad** y baja por la página.
3. Haz clic en **Abrir igualmente** junto a PlotStudio y confirma.

Hazlo solo con un archivo de [esta página](../../releases). Todo el código fuente es abierto, así que también puedes compilar la aplicación tú.

La aplicación se compila y se inicia automáticamente en Macs reales, y **ya se dibujó y cortó un primer trabajo desde una Mac**: por Bluetooth, en una Cameo 5 Alpha real. Otra persona también dibujó con bolígrafo en una Cameo 4 desde una Mac con Intel y macOS 13 (Ventura), por Bluetooth. También se informó de un primer corte con una Portrait 4 desde macOS 27. El USB en Mac y otros modelos todavía no están confirmados. Conecta la máquina por USB o, como novedad, por Bluetooth: abre los ajustes, **Buscar la máquina**, y permite el acceso cuando macOS lo pida. No hay que vincular nada en Configuración del Sistema. Antes cierra Silhouette Studio, y luego [cuéntanos cómo te fue](https://github.com/Vollstrecker1981/plotstudio/issues).

### Windows (versión de prueba)

Descarga `PlotStudio-…-windows.exe` y ábrelo. No está firmado, así que Windows muestra un aviso: haz clic en **Más información** y luego en **Ejecutar de todas formas**.

La aplicación se instala y se inicia automáticamente en un Windows real, pero **nadie ha informado todavía de un corte desde Windows**. Conecta la máquina por USB; el Bluetooth aún no funciona allí. No tienes que cambiar ningún controlador, pero antes cierra Silhouette Studio. Si has cambiado el controlador con Zadig para otro programa, PlotStudio lo detecta y te explica cómo volver al normal. Empieza con un solo cuadrado de prueba en un sobrante y [cuéntanos cómo te fue](https://github.com/Vollstrecker1981/plotstudio/issues).

### Actualizaciones

PlotStudio pregunta a GitHub una vez al día si hay una versión más nueva y muestra un aviso arriba a la derecha. No instala nada por su cuenta, y puedes desactivarlo en Ajustes, General.

### Desde el código fuente

Necesitas Node.js 22.13 o posterior.

```bash
npm ci
```
```bash
npm run build
```
```bash
npm start
```

PlotStudio se abre entonces en tu navegador. `npm run app` inicia la ventana de la aplicación. Sin una máquina puedes probarlo todo con `npm start -- --simulator`.

## Tu primer adhesivo en cinco pasos

1. Escribe un texto (presiona `T`) o arrastra un archivo a la ventana.
2. Cambia a **Hacer** arriba a la derecha y elige tu material.
3. Si aparece un aviso sobre el botón, arréglalo con un clic.
4. Pon el material en la base de corte y carga la base en la máquina.
5. Haz un **corte de prueba** y luego corta.

## Máquinas

| Modelo | Estado |
|---|---|
| **Cameo 4** | probada en la máquina real, por USB y Bluetooth. Dibujo con bolígrafo en un portaherramientas impreso en 3D: haz clic arriba en el portaherramientas y elige “Bolígrafo”. Una persona dibujó por Bluetooth desde una Mac con Intel |
| **Cameo 5 Alpha** | confirmada por una persona con la versión 0.8 por USB: corte de varios materiales y dibujo con bolígrafo. Por Bluetooth desde una Mac: dibujo con bolígrafo y corte de cartulina con la AutoBlade |
| **Cameo 3** | confirmada por una persona con la versión 0.8.1 por Bluetooth: corte de vinilo con la AutoBlade, también en la base de corte A4 de Silhouette (configurada como 12 × 12 pulgadas) |
| **Cameo 4 Plus** | corte de prueba confirmado por una persona con la versión 0.10.1 por USB (papel para impresora de 80 g, fuerza 5, velocidad 8) |
| **Cameo 4 Pro** | confirmado por una persona con la versión 0.22 por USB: marcas de registro detectadas y diseño cortado en una hoja de 24 × 24 pulgadas. Por Bluetooth la conexión todavía se interrumpe durante el corte, así que usa USB |
| **Portrait 4** | confirmado por una persona desde una Mac con macOS 27 por Bluetooth: papel fino cortado con la AutoBlade a profundidad 2 |
| Cameo 5, 5 Plus, 5 Alpha Plus, Cameo Pro MK-II, Portrait 3 | configuradas según notas publicadas, todavía sin probar en una máquina real |
| Cameo 1 y 2, Portrait 1 y 2 | todavía no son compatibles |

PlotStudio reconoce el modelo al conectarlo y ajusta el ancho, las bases de corte y los comandos.

**¿Tienes un modelo que aún no se ha probado?** Haz el primer corte en un sobrante, quédate junto a la máquina y [cuéntanos cómo te fue](https://github.com/Vollstrecker1981/plotstudio/issues). Es lo más útil que puedes hacer por este proyecto.

Para Bluetooth, elige **Buscar la máquina** en los ajustes; no hace falta vincularla antes. Si la máquina rechaza la conexión directa, PlotStudio muestra cómo vincularla. Ahora también se puede elegir una base de corte pequeña (8,5 × 12 pulgadas, A4) en una Cameo. Las dos cosas son nuevas y todavía no están confirmadas en una Cameo real. Si el corte queda desplazado con la base pequeña, elige 12 × 12 pulgadas y A4 como tamaño: eso funcionó en una Cameo 3.

## Conectar una IA

Inicia PlotStudio y ejecuta esto una vez en Claude Code:

```bash
claude mcp add --transport http plotstudio http://127.0.0.1:4747/mcp
```

Luego prueba: *“Haz 12 adhesivos redondos de 4 cm con ‘Mermelada de la abuela’ en curva.”* Otros programas y todas las herramientas: [docs/MCP.md](docs/MCP.md) (en alemán).

## Más

¿Quieres ayudar? La [guía de diseño](DESIGN.md) (en inglés) explica cómo se ve, cómo habla y cómo se comporta PlotStudio.

PlotStudio es gratis. Si te ayuda, puedes [invitarme a un café](https://buymeacoffee.com/plotstudio). ☕

Licencia: [GPL-3.0-or-later](LICENSE). Los motivos son [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) de Microsoft, bajo la licencia MIT. Los textos de las licencias de todas las partes incluidas vienen con cada descarga, en Ajustes, Licencias. El formato de archivo de Silhouette Studio lo describieron [studio3svg](https://github.com/zaydmulani09/studio3svg) y [craft-libs](https://github.com/storytold/craft-libs). El protocolo de la máquina se conoce gracias a las notas del proyecto [inkscape-silhouette](https://github.com/fablabnbg/inkscape-silhouette). PlotStudio es independiente y no está afiliado a Silhouette America.

¿Encontraste un error en el español? Mira [docs/TRADUCCION-ES.md](docs/TRADUCCION-ES.md).

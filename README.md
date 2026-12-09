<div align="center">

<img src="docs/logo.png" alt="Kakera Snap" width="160" />

# Kakera Snap

**Captura, grabación y anotación de pantalla para Windows**

Capturá la pantalla, una ventana, una región o una página entera con scroll, grabá videos con
sonido, anotala con flechas, formas, texto, sellos y lupas, ocultá datos sensibles, copiá su texto
con OCR, fijala en pantalla y exportala en el formato que necesites.

Parte del ecosistema **Kakera Labs**.

![Versión](https://img.shields.io/badge/versión-0.2.0-7c5cfc)
![Tauri](https://img.shields.io/badge/Tauri-2-24c8db)
![React](https://img.shields.io/badge/React-19-61dafb)
![Plataforma](https://img.shields.io/badge/plataforma-Windows-0078d4)
![Licencia](https://img.shields.io/badge/licencia-GPL--3.0-blue)

**[⬇ Descargar la última versión](https://github.com/josevirla10/kakera-snap/releases/latest)**

</div>

---

## Índice

- [Descarga e instalación](#descarga-e-instalación)
- [Captura](#captura)
- [Grabación de pantalla](#grabación-de-pantalla)
- [Fijar en pantalla](#fijar-en-pantalla)
- [Editor](#editor)
- [Sellos](#sellos)
- [Texto y fuentes](#texto-y-fuentes)
- [Menú Imagen](#menú-imagen)
- [OCR: copiar texto](#ocr-copiar-texto)
- [Marca de agua](#marca-de-agua)
- [Herramientas de escritorio](#herramientas-de-escritorio)
- [Guardar, exportar e imprimir](#guardar-exportar-e-imprimir)
- [Historial y proyectos](#historial-y-proyectos)
- [Configuración](#configuración)
- [Atajos de teclado](#atajos-de-teclado)
- [Desarrollo](#desarrollo)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Problemas conocidos](#problemas-conocidos)
- [Licencia](#licencia)

---

## Descarga e instalación

1. Entrá a **[Releases](https://github.com/josevirla10/kakera-snap/releases/latest)** y descargá `Kakera-Snap_<versión>_x64-setup.exe`.
2. Ejecutalo. No pide permisos de administrador: se instala para tu usuario.
   - También está el `.msi` (Windows Installer), pensado para instalar en todos los usuarios de la PC. Ese sí pide permisos de administrador.
3. Kakera Snap queda en el menú Inicio y en la bandeja del sistema.

**Requisitos:** Windows 10 u 11 de 64 bits. Usa WebView2, que ya viene con Windows 11. En Windows 10, si falta, el instalador lo descarga solo.

> El instalador todavía no está firmado digitalmente, así que Windows SmartScreen puede mostrar un aviso. Hacé clic en *Más información → Ejecutar de todas formas*.

**Actualizar:** instalá la versión nueva encima de la anterior. La configuración y el historial se conservan.
**Desinstalar:** *Configuración de Windows → Aplicaciones → Kakera Snap → Desinstalar*.

## Captura

| Modo | Cómo | Detalle |
|---|---|---|
| **Pantalla completa** | `Impr Pant` o botón *Capturar pantalla* | Monitor principal, un monitor específico o todos (una pestaña por monitor) |
| **Ventana activa** | `Alt + Impr Pant` | Captura la ventana enfocada; si no hay ninguna, captura la pantalla completa |
| **Ventana a elección** | Botón *Capturar ventana* | Lista las ventanas abiertas con filtro de búsqueda |
| **Región** | `Ctrl + Impr Pant` o botón *Capturar región* | Selección sobre la pantalla congelada, en **todos los monitores** (ver abajo) |
| **Repetir última región** | `Shift + Impr Pant` o botón ⟳ | Vuelve a capturar exactamente la misma zona, ideal para documentar pasos |
| **Con scroll** | Botón *Con scroll* | Marcás el área que se desplaza (una página web, un documento) y la app hace scroll sola, captura cada paso y une todo en una sola imagen |
| **Desde el portapapeles** | `Ctrl + V` o botón *Pegar* | Sin pestañas abiertas, abre la imagen como pestaña nueva |
| **Desde un archivo** | `Ctrl + O`, botón *Abrir* o arrastrando a la ventana | PNG, JPG, WebP, BMP, GIF, TIFF, ICO o proyectos `.ksnap` |
| **Lienzo en blanco** | `Ctrl + N` o botón *Nuevo* | Presets (Full HD, HD, XGA…), tamaño del portapapeles o personalizado; fondo blanco, negro, transparente o de color |

### Selección de región

- Funciona en **cada monitor**, aunque tengan distinta escala.
- Al pasar el mouse se **resalta la ventana** que está debajo; un clic la selecciona. Sobre el escritorio, un clic toma el monitor entero.
- **Lupa** junto al cursor con las coordenadas y el color del píxel.
- La selección se puede **mover**, **redimensionar** desde 8 agarraderas y ajustar con las flechas (`Alt + flechas` cambia el tamaño).
- Al soltar aparece una barra con **Editar** (`Enter` o doble clic), **Copiar** (`Ctrl + C`), **Guardar** (`Ctrl + S`), **Fijar** (`Ctrl + T`) y **Cancelar** (`Esc`). En la configuración se puede saltear la barra e ir directo al editor o solo copiar.

### General

- Las capturas se guardan **sin pérdida y a la resolución física real** del monitor, también con escalado de Windows (125 %, 150 %…).
- Kakera Snap **se oculta antes de capturar** para no salir en la imagen, y **vuelve al frente** con la captura abierta. Las dos cosas se pueden desactivar.
- **Temporizador** de 3, 5 o 10 segundos (desde la barra o la configuración), para capturar menús desplegables y tooltips.
- **Puntero del mouse** en la captura, opcional.
- **Después de capturar**, puede copiar la imagen al portapapeles y/o guardarla sola en la carpeta de guardado rápido.
- Vive en la **bandeja del sistema** y se abre **una sola vez**: si la ejecutás de nuevo, muestra la ventana que ya estaba abierta. Puede **iniciar con Windows**, minimizada en la bandeja.
- **Notificaciones** de Windows cuando una captura queda en segundo plano o se guarda sola.
- Cada captura abre una **pestaña** propia, con su historial de deshacer/rehacer independiente. Las pestañas con cambios sin guardar muestran un punto.

## Grabación de pantalla

Botón **Grabar** o `Ctrl + Shift + Impr Pant`. El botón pregunta qué grabar:

| Opción | Detalle |
|---|---|
| **Pantalla completa** | Con varios monitores, el menú los lista: *Pantalla 1*, *Pantalla 2*… o *Todas las pantallas* juntas. Con uno solo, *Pantalla completa* |
| **Una ventana…** | Hacés clic sobre la ventana |
| **Una ventana (de la lista)…** | La elegís de una lista, incluidas las minimizadas; la app la trae al frente antes de grabar |
| **Una selección…** | Arrastrás el área a grabar |

- Mientras graba aparecen un **marco rojo** alrededor del área y una **barra flotante** con el tiempo, pausar, detener y guardar, y descartar. Ninguno de los dos sale en el video.
- La barra indica dónde se procesa el video: **GPU** (captura y codificación en la placa de video), **GPU+CPU** (codifica la placa, captura el procesador) o **CPU**. Pasá el mouse por encima para ver el detalle.
- Se graba **el rectángulo de la pantalla**: si otra ventana se pone encima del área, sale en el video.

### Formatos y calidad

| Formato | Notas |
|---|---|
| **MP4 (H.264)** | Se reproduce en todos lados. Recomendado |
| **MP4 (H.265 / HEVC)** | Más o menos la mitad de peso con la misma calidad. Algunas PC necesitan las *Extensiones de video HEVC* gratis de Microsoft Store |
| **GIF animado** | Para clips cortos; sin sonido |

- **Calidad:** baja, media, alta o máxima.
- **Tamaño del video:** 100 %, 75 %, 50 % o 33 % del área grabada.
- **Cuadros por segundo:** 15, 24, 30 o 60 (MP4) y 5, 10, 15 o 20 (GIF).
- **Aceleración por hardware:** usa el codificador de la placa NVIDIA, AMD o Intel cuando está disponible, y la configuración muestra cuál se usa. En MP4 la pantalla también se captura en la placa de video (DXGI Desktop Duplication), así que el procesador casi no trabaja. Si el área ocupa más de un monitor, o el monitor está rotado, se captura con GDI.
- **Resolución máxima:** se graba en la resolución real del área. Si supera lo que acepta el codificador (H.264: 4096 px por lado y unos 4K de superficie; H.265: 8192 px), se reduce sola manteniendo la proporción y la barra lo indica (↓1152p). Por ejemplo, dos monitores de 1440p juntos (5120×1440) quedan en 4096×1152 con H.264 y completos con H.265.
- Codifica con **Media Foundation**, que ya viene con Windows: no hace falta instalar nada.

### Sonido

- **Sin sonido**, **del sistema** (lo que se escucha en la PC), **micrófono** o **ambos** mezclados.
- **Micrófono a elección** de una lista (o el predeterminado de Windows).
- **Volumen** del micrófono y del sistema por separado, de 0 a 200 %.
- **Medidor de nivel en vivo** en la configuración, para probar antes de grabar.
- Audio AAC dentro del MP4, sincronizado con la imagen también en los silencios.

### Al terminar

Se guarda en `Videos\Kakera Snap` o en la carpeta que elijas. Opcionalmente, **pregunta dónde guardar** cada grabación y **muestra el video en su carpeta**.

## Fijar en pantalla

Deja una imagen **flotando siempre visible**, encima de todas las ventanas, para copiar datos de una captura a otra app o tenerla de referencia.

- Desde el botón 📌 de la barra, `Ctrl + T`, o *Fijar* en la barra de la región. Una región fijada aparece **exactamente donde estaba** en la pantalla.
- Se arrastra con el mouse. **Rueda:** zoom. **Ctrl + rueda:** opacidad. **Doble clic** o `Esc`: cerrar.
- **Clic derecho:** copiar, guardar, abrir en el editor, tamaño real, opacidad, cerrar todas.

## Editor

### Herramientas

| Herramienta | Uso |
|---|---|
| **Mover** | Desplaza el lienzo |
| **Seleccionar** | Selecciona, mueve, redimensiona y rota elementos |
| **Recortar** | Recorta la imagen, o copia o corta solo una zona |
| **Flecha** | Punta al final, en los dos extremos o sin punta; se puede curvar |
| **Línea** | Línea recta |
| **Flecha curva** | Flecha con una agarradera en el medio para darle la curva |
| **Rectángulo** | Con borde, relleno opcional o sin borde |
| **Formas** | Rectángulo redondeado, óvalo, triángulo, rombo, pentágono, hexágono, octágono, estrellas de 5 y 6 puntas, globo de diálogo |
| **Resaltador** | Marcador semitransparente con opacidad regulable |
| **Foco** | Oscurece todo menos un óvalo o un rectángulo, con oscurecido regulable |
| **Lupa de detalle** | Círculo con zoom (1,5× a 4×) de una zona, unido a ella por una línea; la lupa y la zona se mueven por separado |
| **Dibujo libre** | Trazo a mano alzada suavizado |
| **Texto** | Texto libre con fuente, tamaño, negrita, cursiva y contorno |
| **Cuadro de texto** | Texto con ajuste de línea dentro de un recuadro que crece al escribir; fondo y borde opcionales |
| **Número** | Badges circulares que se numeran solos (1, 2, 3…) por pestaña |
| **Sellos** | Biblioteca de sellos vectoriales (ver [Sellos](#sellos)) |
| **Desenfocar** | Oculta datos sensibles desenfocando una zona |
| **Zoom** | Acerca la vista con un click |
| **Cuentagotas** | Toma un color de la imagen para la paleta, con una muestra junto al cursor |

### Editar elementos ya creados

Todo lo que dibujás sigue siendo editable:

- **Mover, redimensionar y rotar** con agarraderas. Con `Shift`, la rotación salta de a 15°. Las flechas del teclado mueven la selección (con `Shift`, de a 10 px).
- **Selección múltiple:** `Shift` o `Ctrl` + clic para sumar elementos, o arrastrar un recuadro en una zona vacía. `Ctrl + A` selecciona todo. Se mueven, copian y borran juntos.
- **Alinear y repartir:** con dos o más elementos seleccionados aparece una barra para alinearlos (izquierda, centro, derecha, arriba, medio, abajo) y repartirlos de forma pareja.
- **Copiar, cortar, duplicar y pegar elementos** con `Ctrl + C`, `Ctrl + X`, `Ctrl + D` y `Ctrl + V`, también entre pestañas. `Ctrl + V` pega lo último que copiaste: un elemento, o una imagen copiada en otra app.
- **Color:** la paleta recolorea el elemento seleccionado. Incluye 8 colores rápidos y un selector personalizado.
- **Grosor:** tres tamaños rápidos más un valor exacto de 1 a 50 px. Rectángulos, formas y cuadros de texto pueden quedar **sin borde**.
- **Relleno:** sin relleno, color actual, blanco, negro o personalizado, para rectángulos, formas y cuadros de texto.
- **Orden de capas:** traer al frente o adelante, enviar atrás o al fondo, con click derecho o con atajos.
- **Deshacer y rehacer** hasta 50 pasos (botones en la barra o `Ctrl + Z` / `Ctrl + Y`), incluidos los recortes, los filtros y los cambios de tamaño.

La selección se marca con un brillo celeste, así siempre ves el color y el grosor reales mientras editás.

### Vista

- Zoom de 25 % a 1000 % con `Ctrl + rueda`, centrado en el cursor.
- Desplazamiento con el botón central del mouse.
- Pegado de imágenes como capas que se pueden mover, redimensionar y rotar, recortadas a los bordes del lienzo.

## Sellos

Un selector con sellos vectoriales de diseño propio, organizados en categorías:

| Categoría | Sellos |
|---|---|
| **Números** | Badges de 8 colores (activan la herramienta Número) |
| **Cursores** | Puntero, mano, cursor de texto, clic |
| **Flechas** | 8 direcciones, chevrons, flechas de retorno, flechas en círculo |
| **Marcadores** | Ubicación, chinche, bandera, marcador, etiqueta, estrella, corazón, me gusta, idea |
| **Íconos** | Pregunta, importante, información, advertencia, prohibido, correcto, incorrecto, agregar, quitar, tilde, cruz, más, menos |

Los sellos toman el color de la paleta (los cursores mantienen su blanco y negro), se colocan con un click y, al ser vectoriales, se ven nítidos en cualquier tamaño. Al redimensionarlos mantienen su proporción.

## Texto y fuentes

- **Todas las fuentes instaladas** en el sistema y en tu usuario, en un selector con buscador. Cada fuente se muestra con su propia tipografía.
- Tamaño libre de 6 a 300 px, negrita y cursiva.
- **Contorno** de 0 a 20 px, en negro, blanco, el color actual o uno personalizado.

## Menú Imagen

Las ventanas de este menú se pueden **mover arrastrando su título**, para ver la imagen de atrás.

### Filtros y efectos

Panel con **vista previa en vivo** que se aplica a la imagen completa:

- **Presets:** Original, B/N, Sepia, Vintage, Frío, Cálido, Alto contraste, Invertido, Desvaído.
- **Ajustes:** brillo, contraste, saturación, tono, escala de grises, sepia, invertir, desenfoque, pixelado y viñeta.
- **Comparar:** mantené apretado el botón para ver el original.

### Redimensionar

- **Tamaño de imagen:** escala la imagen y sus anotaciones, con proporción fija y atajos de 25 % a 200 %.
- **Tamaño de lienzo:** agrega o recorta espacio alrededor, con anclaje (9 posiciones) y fondo transparente, blanco, negro o de color.

### Embellecer

Para compartir capturas con estilo: **fondo** degradado, liso o transparente, **margen**, **bordes redondeados**, **sombra** y **marco de ventana** claro u oscuro, con vista previa.

### Ocultar datos sensibles

Busca con OCR **correos, teléfonos, números de tarjeta, IBAN, direcciones IP, enlaces y números largos** (cuentas, CBU, CUIT, documentos). Elegís cuáles tapar en una lista o haciendo clic en la vista previa, y si se **difuminan** o se **tapan en negro**. Cada uno queda como un elemento que podés mover o borrar.

### Unir capturas

Combina varias pestañas (con sus anotaciones) en una sola imagen: **una al lado de otra**, **una debajo de otra** o en **cuadrícula**, con separación, alineación, fondo, orden y vista previa.

Todo se procesa a resolución nativa y se puede deshacer. Las anotaciones siguen siendo editables: se escalan o se mueven junto con la imagen.

## OCR: copiar texto

Reconoce el texto de una captura con el motor que ya trae Windows, **sin internet**:

- **Imagen → Copiar texto (OCR)** lee la imagen completa.
- En la herramienta **Recortar**, el botón de texto de la barra flotante lee **solo la zona marcada**.

El texto se copia al portapapeles automáticamente y se puede corregir antes de volver a copiarlo. El idioma se elige entre los instalados en Windows (o automático); para sumar idiomas: *Configuración de Windows → Hora e idioma → Idioma*.

## Marca de agua

- **De texto** (color, fuente, negrita) o **de imagen** (ideal: PNG con transparencia).
- **Tamaño** relativo a la captura, **opacidad**, **rotación** y **margen**.
- **9 posiciones** o **mosaico** que cubre toda la imagen.
- **Vista previa** en vivo en la configuración.

Se usa de dos formas:

1. **Insertarla** desde *Imagen → Marca de agua*, como un elemento más que podés mover y ajustar.
2. **Aplicarla automáticamente** a todo lo que guardás o copiás, sin que aparezca en el editor.

## Herramientas de escritorio

Menú **Herramientas** de la barra:

| Herramienta | Uso |
|---|---|
| **Gotero de pantalla** | Clic en cualquier píxel de la pantalla: copia su color en hexadecimal y lo deja elegido en el editor |
| **Regla en pantalla** | Regla flotante en píxeles reales de la pantalla; se arrastra, se alarga desde el extremo y gira con clic derecho |
| **Transportador en pantalla** | Dos brazos arrastrables que miden el ángulo entre ellos (`Shift` salta de a 15°) |

## Guardar, exportar e imprimir

| Acción | Atajo | Detalle |
|---|---|---|
| **Guardar rápido** | `Ctrl + S` | Sin diálogo, en la carpeta elegida (por defecto `Imágenes\Kakera Snap`), con nombre automático; nunca pisa un archivo existente |
| **Guardar como…** | `Ctrl + Shift + S` | Elegís carpeta, nombre y formato |
| **Guardar proyecto** | Menú *Guardar* | Archivo `.ksnap` con la imagen y las anotaciones editables |
| **Exportar todas a PDF** | Menú *Guardar* | Un PDF con una página por pestaña |
| **Imprimir** | `Ctrl + P` | Solo la imagen, en horizontal o vertical según su forma |
| **Copiar** | `Ctrl + C` (sin selección) o botón *Copiar* | La imagen final al portapapeles |

El **nombre automático** se arma con un patrón configurable: `{date}`, `{time}`, `{year}`, `{month}`, `{day}`, `{hour}`, `{minute}`, `{second}` (por defecto `kakera-snap-{date}-{time}`).

### Formatos

| Formato | Notas |
|---|---|
| **PNG** | Sin pérdida, con transparencia (predeterminado) |
| **JPEG** | Calidad configurable (40–100 %); la transparencia se aplana sobre blanco |
| **WebP** | Sin pérdida, con transparencia |
| **BMP** | Sin pérdida |
| **TIFF** | Sin pérdida |
| **GIF** | 256 colores |
| **PDF** | La imagen a tamaño real (96 ppp) |

- Se exporta siempre a la **resolución nativa** de la imagen, sin importar el zoom.
- El diálogo de guardar propone el **último formato usado**, que también es el del guardado rápido.

### Cambios sin guardar

Al cerrar una pestaña (`Ctrl + W`, la × o clic con la rueda), la ventana (la app queda en la bandeja) o salir desde la bandeja, si hay capturas sin guardar la app pregunta: **Guardar todo** (en la carpeta de guardado rápido), **Guardar como…**, **No guardar** o **Cancelar**.

## Historial y proyectos

- **Recientes:** cada captura se guarda sola en un historial (las últimas 60) con sus **anotaciones editables**. Desde el botón *Recientes* la reabrís y seguís editando, incluso después de cerrar la app. Se puede desactivar o borrar.
- **Proyectos `.ksnap`:** guardan la imagen y todas las anotaciones; se abren con `Ctrl + O` o arrastrándolos a la ventana.

## Configuración

La ventana de configuración se organiza en pestañas:

| Pestaña | Opciones |
|---|---|
| **General** | Monitor a capturar (tarjetas con el monitor dibujado a su proporción real), ocultar al capturar, puntero del mouse, mostrar la app después de capturar, qué hacer al seleccionar una región, temporizador, copiar/guardar después de capturar, notificaciones, historial, iniciar con Windows, idioma |
| **Apariencia** | Tema, temas personalizados, estilo de los botones de la barra |
| **Exportación** | Carpeta y nombre del guardado rápido, formato por defecto, calidad JPEG |
| **Grabación** | Formato, calidad, resolución, fps, sonido, micrófono, volúmenes y medidor, aceleración por hardware y codificador en uso, carpeta, preguntar dónde guardar, mostrar en carpeta, puntero |
| **Marca de agua** | Toda la configuración de la marca de agua |
| **Atajos** | Atajos globales configurables (con aviso si otra app los tiene tomados) y lista de atajos del editor |
| **Acerca de** | Versión |

### Temas

- **Incluidos:** Oscuro, Claro, Medianoche, Bosque, Sakura y Alto contraste.
- **Sistema:** sigue el modo claro u oscuro de Windows en vivo.
- **Personalizados:** se crean a partir de cualquier tema, con nombre y 8 colores (fondo, paneles, botones, bordes, texto, texto secundario, acento y texto sobre acento). Los cambios se aplican al instante en todas las ventanas.

### Barra de herramientas

Los botones de la barra pueden mostrarse como **texto**, **íconos** (con el nombre y el atajo en el tooltip) o **ícono + texto**. Si no entran en la ventana, la barra se desplaza de costado.

### Idiomas

Español e inglés.

## Atajos de teclado

### Globales (configurables)

Se cambian en *Configuración → Atajos*: tocás *Cambiar* y presionás la combinación. Cada atajo muestra si está activo o si otra aplicación ya lo tiene tomado.

| Atajo por defecto | Acción |
|---|---|
| `Impr Pant` | Pantalla completa |
| `Alt + Impr Pant` | Ventana activa |
| `Ctrl + Impr Pant` | Región |
| `Shift + Impr Pant` | Repetir última región |
| `Ctrl + Shift + Impr Pant` | Grabar una selección / detener la grabación |
| *(sin asignar)* | Gotero de pantalla |

### Editor

| Atajo | Acción |
|---|---|
| `Ctrl + N` | Nuevo lienzo |
| `Ctrl + O` | Abrir imagen o proyecto |
| `Ctrl + S` | Guardar rápido |
| `Ctrl + Shift + S` | Guardar como… |
| `Ctrl + P` | Imprimir |
| `Ctrl + T` | Fijar en pantalla |
| `Ctrl + W` | Cerrar pestaña |
| `Ctrl + C` | Copiar elemento seleccionado (sin selección: la imagen) |
| `Ctrl + X` | Cortar elemento seleccionado |
| `Ctrl + D` | Duplicar elemento seleccionado |
| `Ctrl + V` | Pegar elemento o imagen |
| `Ctrl + A` | Seleccionar todos los elementos |
| `Supr` | Borrar elemento seleccionado |
| Flechas / `Shift + flechas` | Mover la selección 1 px / 10 px |
| `Ctrl + Z` / `Ctrl + Y` | Deshacer / rehacer |
| `Ctrl + ]` / `Ctrl + Shift + ]` | Traer adelante / al frente |
| `Ctrl + [` / `Ctrl + Shift + [` | Enviar atrás / al fondo |
| `Enter` / `Esc` | Confirmar / cancelar recorte |
| `Shift` (al rotar) | Rotar de a 15° |

### Vista

| Atajo | Acción |
|---|---|
| `Ctrl + rueda` | Acercar / alejar |
| `Ctrl + 0` | Restablecer zoom |
| Botón central | Desplazar el lienzo |

## Desarrollo

### Stack

| Capa | Tecnologías |
|---|---|
| **Escritorio** | [Tauri 2](https://tauri.app) (Rust) |
| **Interfaz** | React 19, TypeScript 5.8, Vite 7 |
| **Lienzo** | Konva 9 + react-konva |
| **Estado** | Zustand 5 (la configuración persiste en `localStorage`) |
| **Rust** | `xcap` (captura), `arboard` (portapapeles), `image` (codificación y GIF), `fontdb` (fuentes del sistema), `windows` (GDI, DWM, Direct3D 11 y DXGI, OCR de Windows, Media Foundation para MP4, WASAPI para audio, scroll), plugins de Tauri `global-shortcut`, `dialog`, `autostart`, `notification` y `single-instance` |

### Requisitos

- [Node.js](https://nodejs.org) 20 o superior
- [Rust](https://rustup.rs) estable
- [Requisitos de Tauri para Windows](https://tauri.app/start/prerequisites/): Microsoft C++ Build Tools y WebView2

### Comandos

```bash
npm install          # dependencias
npm run tauri dev    # app en modo desarrollo (recarga en caliente)
npm run tauri build  # instalador de producción (NSIS y MSI)
```

> Usá `npm run tauri …`, no `cargo tauri …`: el CLI de Tauri se instala como dependencia del proyecto.

> El perfil de desarrollo compila optimizado (`opt-level`) para que la grabación y el procesamiento de imágenes vayan fluidos también en modo dev. La primera compilación tarda unos minutos más.

## Estructura del proyecto

```
index.html, settings.html, overlay.html, tools.html   Páginas de cada ventana

src-tauri/
  src/lib.rs              Comandos Tauri: captura, selección de región en todos los
                          monitores, portapapeles, guardado, PDF, historial, atajos,
                          OCR, grabación, imágenes fijadas, herramientas, bandeja
  src/native.rs           APIs de Windows: puntero, OCR (con posición de palabras),
                          scroll, ventanas visibles (DWM), captura rápida de región (GDI),
                          traer ventanas al frente, ocultar ventanas de las capturas
  src/recorder.rs         Grabación: hilo de captura + hilo de codificación,
                          MP4 (H.264/H.265, Media Foundation) y GIF
  src/gpu_capture.rs      Captura en la GPU para MP4: DXGI Desktop Duplication,
                          recorte, puntero y conversión a NV12 con el procesador de
                          video de D3D11; las texturas van directo al codificador
  src/audio.rs            Sonido del sistema y micrófono (WASAPI), mezcla y medidor
  src/pdf.rs              Escritor de PDF (una imagen por página)
  tauri.conf.json         Ventanas (principal y configuración)

src/
  App.tsx                 Layout, guardar/imprimir/fijar, cierre con cambios sin guardar
  components/
    Toolbar.tsx           Barra de acciones (texto / íconos / ambos) con menús
    TabBar.tsx            Pestañas de capturas
    ToolsSidebar.tsx      Herramientas, colores, grosor, relleno, texto
    EditorCanvas.tsx      Lienzo Konva: anotaciones, selección múltiple, recorte, zoom
    FontPicker.tsx        Selector de fuentes con buscador
    StampPicker.tsx       Selector de sellos
    FiltersModal.tsx      Filtros y efectos
    ResizeModal.tsx       Tamaño de imagen y de lienzo
    BeautifyModal.tsx     Embellecer
    RedactModal.tsx       Ocultar datos sensibles
    CombineModal.tsx      Unir capturas
    OcrModal.tsx          Texto de la imagen (OCR)
    HistoryModal.tsx      Capturas recientes
    NewCanvasModal.tsx    Nuevo lienzo
    WindowPickerModal.tsx Lista de ventanas (capturar o grabar)
    UnsavedChangesModal.tsx  Aviso de cambios sin guardar
  lib/
    stamps.ts             Biblioteca de sellos vectoriales
    filters.ts            Filtros y efectos (canvas 2D)
    watermark.ts          Dibujo de la marca de agua
    themes.ts             Temas y cálculo de colores derivados
    transform.ts          Escalar y mover anotaciones
    beautify.ts           Fondo, margen, sombra y marco
    sensitive.ts          Detección de datos sensibles en el texto del OCR
    combine.ts            Distribución y unión de imágenes
    blur.ts               Desenfoque de una zona
    print.ts              Impresión
    canvasReady.ts        Espera a que una pestaña termine de dibujarse
    project.ts            Formato de proyecto .ksnap
    hotkeys.ts            Atajos: grabar y mostrar combinaciones
    filename.ts           Nombre automático de archivos
    noBrowserMenus.ts     Sin menú del navegador ni atajos de recarga
  hooks/
    useCapture.ts         Captura, grabación, guardado y portapapeles
    useDraggableModal.ts  Ventanas internas que se arrastran por el título
    useTheme.ts           Aplica el tema en cada ventana
    useHistorySync.ts     Guarda las pestañas en el historial
  store/
    editorStore.ts        Pestañas, anotaciones, historial, cambios sin guardar
    settingsStore.ts      Configuración persistente
  windows/
    overlay/              Selección de región, ventana, gotero (una por monitor)
    settings/             Ventana de configuración
    tools/                Imagen fijada, regla, transportador, barra y marco de grabación
  i18n/                   Textos en español e inglés
```

## Problemas conocidos

- **Un atajo figura "en uso por otra app":** en Windows, cada atajo global lo puede tener una sola aplicación. Liberalo en la otra herramienta de capturas o elegí otra combinación en *Configuración → Atajos*. Para `Impr Pant` también conviene desactivar *Configuración de Windows → Accesibilidad → Teclado → Usar el botón Imprimir pantalla para abrir la recortadura de pantalla*.
- **Captura con scroll y elementos fijos:** los encabezados o pies de página fijos (que no se mueven al hacer scroll) pueden repetirse en la imagen final. Conviene marcar solo la zona que se desplaza.
- **Ventanas protegidas:** el contenido con protección DRM (algunos reproductores de video) se captura en negro. Es una restricción del sistema.
- **Grabación en H.265:** si Windows no tiene el codificador HEVC, la grabación avisa al empezar. Instalá las *Extensiones de video HEVC* de Microsoft Store o usá H.264.
- **Micrófono que no graba:** revisá *Configuración de Windows → Privacidad y seguridad → Micrófono* y permití el acceso a las aplicaciones de escritorio.
- **Marco y barra de grabación visibles en el video:** ocultarlos de la captura requiere Windows 10 versión 2004 o posterior.
- **Instalador sin firmar:** Windows SmartScreen puede avisar al instalar; *Más información → Ejecutar de todas formas*.

## Licencia

[GPL-3.0](LICENSE) © 2026 Kakera Labs.

Kakera Snap es software libre y gratuito: podés usarlo para lo que quieras, estudiarlo, modificarlo y compartirlo. Si distribuís la app o una versión modificada, tenés que mantener los créditos y el aviso de copyright, publicar el código fuente completo y hacerlo bajo esta misma licencia.

La app se ofrece **"tal cual", sin garantías** de ningún tipo (ver [LICENSE](LICENSE)).

---

<div align="center">

© 2026 Kakera Labs

</div>

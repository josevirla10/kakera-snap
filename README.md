<div align="center">

<img src="docs/logo.png" alt="Kakera Snap" width="160" />

# Kakera Snap

**Captura y anotación de pantalla para Windows**

Capturá la pantalla, una ventana, una región o una página entera con scroll, anotala con
flechas, formas, texto, sellos y lupas, copiá su texto con OCR, embellecela con fondo y sombra,
y exportala en el formato que necesites.

Parte del ecosistema **Kakera Labs**.

![Versión](https://img.shields.io/badge/versión-0.1.0-7c5cfc)
![Tauri](https://img.shields.io/badge/Tauri-2-24c8db)
![React](https://img.shields.io/badge/React-19-61dafb)
![Plataforma](https://img.shields.io/badge/plataforma-Windows-0078d4)

</div>

---

## Índice

- [Captura](#captura)
- [Editor](#editor)
- [Sellos](#sellos)
- [Texto y fuentes](#texto-y-fuentes)
- [Menú Imagen](#menú-imagen)
- [OCR: copiar texto](#ocr-copiar-texto)
- [Marca de agua](#marca-de-agua)
- [Guardar y exportar](#guardar-y-exportar)
- [Historial y proyectos](#historial-y-proyectos)
- [Configuración](#configuración)
- [Atajos de teclado](#atajos-de-teclado)
- [Desarrollo](#desarrollo)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Problemas conocidos](#problemas-conocidos)

---

## Captura

| Modo | Cómo | Detalle |
|---|---|---|
| **Pantalla completa** | `Impr Pant` o botón *Capturar pantalla* | Monitor principal, un monitor específico o todos (una pestaña por monitor) |
| **Ventana activa** | `Alt + Impr Pant` | Captura la ventana enfocada; si no hay ninguna, captura la pantalla completa |
| **Ventana a elección** | Botón *Capturar ventana* | Lista las ventanas abiertas con filtro de búsqueda |
| **Región** | `Ctrl + Impr Pant` o botón *Capturar región* | Selección con el mouse sobre la pantalla congelada, con medidas en vivo |
| **Con scroll** | Botón *Con scroll* | Marcás el área que se desplaza (una página web, un documento) y la app hace scroll sola, captura cada paso y une todo en una sola imagen |
| **Desde el portapapeles** | `Ctrl + V` o botón *Pegar* | Sin pestañas abiertas, abre la imagen como pestaña nueva |
| **Desde un archivo** | `Ctrl + O`, botón *Abrir* o arrastrando a la ventana | PNG, JPG, WebP, BMP, GIF, TIFF, ICO o proyectos `.ksnap` |
| **Lienzo en blanco** | `Ctrl + N` o botón *Nuevo* | Presets (Full HD, HD, XGA…), tamaño del portapapeles o personalizado; fondo blanco, negro, transparente o de color |

- Las capturas se guardan **sin pérdida y a la resolución física real** del monitor, también con escalado de Windows (125 %, 150 %…).
- Kakera Snap **se oculta antes de capturar** para no salir en la imagen, y **vuelve al frente** con la captura abierta. Las dos cosas se pueden desactivar.
- **Temporizador** de 3, 5 o 10 segundos (desde la barra o la configuración), para capturar menús desplegables y tooltips.
- **Puntero del mouse** en la captura, opcional.
- **Después de capturar**, puede copiar la imagen al portapapeles y/o guardarla sola en la carpeta de guardado rápido.
- Vive en la **bandeja del sistema**: cerrar la ventana la oculta, y el menú de la bandeja permite capturar sin abrirla. Puede **iniciar con Windows**, minimizada en la bandeja.
- **Notificaciones** de Windows cuando una captura queda en segundo plano o se guarda sola.
- Cada captura abre una **pestaña** propia, con su historial de deshacer/rehacer independiente.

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

- **Mover, redimensionar y rotar** con agarraderas. Con `Shift`, la rotación salta de a 15°.
- **Color:** la paleta recolorea el elemento seleccionado. Incluye 8 colores rápidos y un selector personalizado.
- **Grosor:** tres tamaños rápidos más un valor exacto de 1 a 50 px. Rectángulos, formas y cuadros de texto pueden quedar **sin borde**.
- **Relleno:** sin relleno, color actual, blanco, negro o personalizado, para rectángulos, formas y cuadros de texto.
- **Orden de capas:** traer al frente o adelante, enviar atrás o al fondo, con click derecho o con atajos.
- **Copiar y pegar elementos** dentro del lienzo (`Ctrl + C` / `Ctrl + V`).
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

## Guardar y exportar

| Acción | Atajo | Detalle |
|---|---|---|
| **Guardar rápido** | `Ctrl + S` | Sin diálogo, en la carpeta elegida (por defecto `Imágenes\Kakera Snap`), con nombre automático; nunca pisa un archivo existente |
| **Guardar como…** | `Ctrl + Shift + S` | Elegís carpeta, nombre y formato |
| **Guardar proyecto** | Menú *Guardar* | Archivo `.ksnap` con la imagen y las anotaciones editables |
| **Copiar** | Botón *Copiar* | La imagen final al portapapeles |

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

- Se exporta siempre a la **resolución nativa** de la imagen, sin importar el zoom.
- El diálogo de guardar propone el **último formato usado**, que también es el del guardado rápido.

## Historial y proyectos

- **Recientes:** cada captura se guarda sola en un historial (las últimas 60) con sus **anotaciones editables**. Desde el botón *Recientes* la reabrís y seguís editando, incluso después de cerrar la app. Se puede desactivar o borrar.
- **Proyectos `.ksnap`:** guardan la imagen y todas las anotaciones; se abren con `Ctrl + O` o arrastrándolos a la ventana.

## Configuración

La ventana de configuración se organiza en pestañas:

| Pestaña | Opciones |
|---|---|
| **General** | Monitor a capturar (tarjetas con el monitor dibujado a su proporción real), ocultar al capturar, puntero del mouse, mostrar la app después de capturar, temporizador, copiar/guardar después de capturar, notificaciones, historial, iniciar con Windows, idioma |
| **Apariencia** | Tema, temas personalizados, estilo de los botones de la barra |
| **Exportación** | Carpeta y nombre del guardado rápido, formato por defecto, calidad JPEG |
| **Marca de agua** | Toda la configuración de la marca de agua |
| **Atajos** | Atajos de captura configurables (con aviso si otra app los tiene tomados) y lista de atajos del editor |
| **Acerca de** | Versión |

### Temas

- **Incluidos:** Oscuro, Claro, Medianoche, Bosque, Sakura y Alto contraste.
- **Sistema:** sigue el modo claro u oscuro de Windows en vivo.
- **Personalizados:** se crean a partir de cualquier tema, con nombre y 8 colores (fondo, paneles, botones, bordes, texto, texto secundario, acento y texto sobre acento). Los cambios se aplican al instante en todas las ventanas.

### Barra de herramientas

Los botones de la barra pueden mostrarse como **texto**, **íconos** (con el nombre y el atajo en el tooltip) o **ícono + texto**.

### Idiomas

Español e inglés.

## Atajos de teclado

### Captura (globales, configurables)

Se cambian en *Configuración → Atajos*: tocás *Cambiar* y presionás la combinación. Cada atajo muestra si está activo o si otra aplicación ya lo tiene tomado.

| Atajo por defecto | Acción |
|---|---|
| `Impr Pant` | Pantalla completa |
| `Alt + Impr Pant` | Ventana activa |
| `Ctrl + Impr Pant` | Región |

### Editor

| Atajo | Acción |
|---|---|
| `Ctrl + N` | Nuevo lienzo |
| `Ctrl + O` | Abrir imagen o proyecto |
| `Ctrl + S` | Guardar rápido |
| `Ctrl + Shift + S` | Guardar como… |
| `Ctrl + V` | Pegar imagen o elemento |
| `Ctrl + C` | Copiar elemento seleccionado |
| `Supr` | Borrar elemento seleccionado |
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
| **Rust** | `xcap` (captura), `arboard` (portapapeles), `image` (codificación), `fontdb` (fuentes del sistema), `windows` (puntero, OCR de Windows, scroll), plugins de Tauri `global-shortcut`, `dialog`, `autostart` y `notification` |

### Requisitos

- [Node.js](https://nodejs.org) 20 o superior
- [Rust](https://rustup.rs) estable
- [Requisitos de Tauri para Windows](https://tauri.app/start/prerequisites/): Microsoft C++ Build Tools y WebView2

### Comandos

```bash
npm install          # dependencias
npm run tauri dev    # app en modo desarrollo (recarga en caliente)
npm run tauri build  # instalador de producción
```

> Usá `npm run tauri …`, no `cargo tauri …`: el CLI de Tauri se instala como dependencia del proyecto.

## Estructura del proyecto

```
src-tauri/
  src/lib.rs              Comandos Tauri: captura, captura con scroll, portapapeles,
                          guardado, historial, atajos, OCR, bandeja, ventanas
  src/native.rs           APIs de Windows: puntero en la captura, OCR, scroll
  tauri.conf.json         Ventanas (principal y configuración)

src/
  App.tsx                 Layout: barra → pestañas → [herramientas + editor]
  components/
    Toolbar.tsx           Barra de acciones (texto / íconos / ambos)
    TabBar.tsx            Pestañas de capturas
    ToolsSidebar.tsx      Herramientas, colores, grosor, relleno, texto
    EditorCanvas.tsx      Lienzo Konva: anotaciones, selección, recorte, zoom
    FontPicker.tsx        Selector de fuentes con buscador
    StampPicker.tsx       Selector de sellos
    FiltersModal.tsx      Filtros y efectos
    ResizeModal.tsx       Tamaño de imagen y de lienzo
    BeautifyModal.tsx     Embellecer
    OcrModal.tsx          Texto de la imagen (OCR)
    HistoryModal.tsx      Capturas recientes
    NewCanvasModal.tsx    Nuevo lienzo
    WindowPickerModal.tsx Captura de ventana a elección
  lib/
    stamps.ts             Biblioteca de sellos vectoriales
    filters.ts            Filtros y efectos (canvas 2D)
    watermark.ts          Dibujo de la marca de agua
    themes.ts             Temas y cálculo de colores derivados
    transform.ts          Escalar y mover anotaciones
    beautify.ts           Fondo, margen, sombra y marco
    project.ts            Formato de proyecto .ksnap
    hotkeys.ts            Atajos: grabar y mostrar combinaciones
    filename.ts           Nombre automático de archivos
  hooks/
    useCapture.ts         Captura, guardado y portapapeles
    useTheme.ts           Aplica el tema en cada ventana
    useHistorySync.ts     Guarda las pestañas en el historial
  store/
    editorStore.ts        Pestañas, anotaciones, historial
    settingsStore.ts      Configuración persistente
  windows/
    overlay/              Selección de región
    settings/             Ventana de configuración
  i18n/                   Textos en español e inglés
```

## Problemas conocidos

- **Un atajo figura "en uso por otra app":** en Windows, cada atajo global lo puede tener una sola aplicación. Liberalo en la otra herramienta de capturas o elegí otra combinación en *Configuración → Atajos*. Para `Impr Pant` también conviene desactivar *Configuración de Windows → Accesibilidad → Teclado → Usar el botón Imprimir pantalla para abrir la recortadura de pantalla*.
- **Captura con scroll y elementos fijos:** los encabezados o pies de página fijos (que no se mueven al hacer scroll) pueden repetirse en la imagen final. Conviene marcar solo la zona que se desplaza.
- **Ventanas protegidas:** el contenido con protección DRM (algunos reproductores de video) se captura en negro. Es una restricción del sistema.

---

<div align="center">

© Kakera Labs

</div>

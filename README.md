# Diario Personal para Obsidian

Diario local en español para escribir y consultar notas Markdown. Inspirado en Historia Clínica para Obsidian y HealthDeck (fjordor-dev, MIT). Versión experimental 0.3.1.

La vista Hoy organiza la escritura, el calendario y el resumen mensual en tarjetas adaptables. El menú permanece arriba. Usa Arial o una fuente de palo seco del sistema sin descargas externas.

## Buscar una palabra o frase

1. Pulsá **Buscar** en la cabecera, incluso con el menú oculto. También podés usar el comando **Diario Personal → Buscar en el diario** y asignarle un atajo desde Obsidian.
2. Escribí un término o una frase, sin comillas. Por ejemplo, `cafe con leche` encuentra «CAFÉ con leche». Se ignoran tildes, mayúsculas y espacios repetidos. La ñ se distingue de la n.
3. En **Filtros** podés elegir **Palabra completa** para que «mar» no incluya «martes», además de fechas, ánimo, etiqueta y categoría. **Quitar filtros** mantiene la búsqueda.
4. Cada resultado muestra un fragmento y la hora cuando está disponible. Tocá la tarjeta para saltar al primer hallazgo del día. Las flechas recorren las coincidencias de esa nota. **Volver** recupera los resultados y la posición de lectura.

La búsqueda compara texto literal dentro de cada anotación y también revisa título, sumario, etiquetas, ánimo, categoría y fecha ISO. No interpreta expresiones regulares. No une frases entre anotaciones. Las marcas se muestran en texto plano, sin cambiar los archivos. El botón del libro abre la lectura Markdown y permite editar. El índice y la consulta se mantienen en memoria. La búsqueda se limita al directorio del diario y a notas con nombre de fecha válida.

## Vistas de la versión 0.3.0

- **Hoy** reúne las últimas anotaciones, el acceso a escritura, días anteriores y recuerdos de la misma fecha del mes anterior y de años anteriores, si existen.
- **Historial** contiene el buscador y muestra los resultados en grupos de 40.
- **Calendario** usa un punto para los días con texto, borde para hoy y fondo para la selección. Al cambiar de mes se selecciona hoy si corresponde, el último día registrado en ese mes o su primer día. Al escribir se muestra la fecha elegida.
- **Resumen** incluye actividad mensual, frecuencia por mes, ánimo, energía y exportación. Los datos ausentes no se computan como ceros.

La navegación se adapta al ancho del panel. La tipografía con serifas se puede desactivar en Ajustes. Al agregar texto, lo escrito antes queda disponible en un desplegable.

## Datos e instalación de prueba

El diario usa un archivo por día en `01_diario/01_personal/AAAA/MM/AAAA-MM-DD.md`, con propiedades YAML opcionales y anotaciones horarias. Se conserva la estructura anterior. No requiere servicios externos, telemetría ni bases de datos.

Copiá únicamente `main.js`, `styles.css` y `manifest.json` a `.obsidian/plugins/diario-personal/` en una bóveda de prueba. Conservá `data.json` si estás actualizando. Activá el complemento en los ajustes de Obsidian. Antes de usarlo en producción, comprobá el teclado en Android y los temas de escritorio.

## Validación

Ejecutá `node --check main.js` y `node --test tests/*.test.cjs`. Para la prueba manual, buscá varias coincidencias en una nota extensa, recorré las marcas y volvé al historial. Verificá un cambio de mes, el guardado con el teclado abierto y la exportación de un período.

## Privacidad

No subas notas, adjuntos, configuraciones privadas ni credenciales a este repositorio.

## Historial de versiones anteriores

### Funciones de 0.2.0

Calendario mensual, editor Markdown con detección de conflictos, recopilaciones por período y exportación Markdown/HTML autónomo en `01_diario/Informes`. Los informes no se sobrescriben ni se indexan como entradas. El HTML presenta el Markdown como texto, sin ejecutar contenido ni cargar recursos externos. No se ha probado todavía en Obsidian real.

### 0.2.1

Al añadir texto se muestra el contenido completo del día en modo lectura, antes del campo de escritura. El formulario no vuelve a pedir propiedades si el archivo existe. Se conserva la escritura por adición sin reescribir el texto anterior.

### 0.2.2

Corrección del editor móvil: una sola superficie de desplazamiento al escribir, encabezado y navegación ocultos durante el foco, altura ajustada al viewport visible y restauración al cerrar el teclado. Se aplica a edición y adición de texto. Requiere prueba real en Android.

### 0.2.3

Tarjetas de entradas pulsables en toda su superficie, sin botón de libro separado. Al pulsar se abre la vista completa de la nota, con edición opcional. Previsualizaciones un 10 % más pequeñas y espaciado reducido. No cambia el contenido de las notas.

## 0.5.4

El editor de notas completas ocupa la altura disponible. En móvil, el teclado reduce el área visible sin imponer un máximo fijo al campo de texto; el contenedor permite desplazar hasta Guardar cambios y Cancelar. Se evita el desplazamiento automático del campo completo durante el foco para no impedir el desplazamiento manual. Pendiente de prueba en dispositivo.

## 0.5.5

Editor completo con campo autoexpandible según el contenido y desplazamiento único de la página. Los botones quedan en el flujo normal con reserva inferior de 112 px más la zona segura del dispositivo. Se elimina el ajuste manual del viewport para este editor, evitando descontar dos veces el teclado de Android. Pendiente de prueba física.

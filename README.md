# Diario Personal para Obsidian

Complemento local en español para escribir y consultar un diario Markdown. Desarrollo independiente, inspirado en Historia Clínica para Obsidian y HealthDeck (fjordor-dev, MIT).

## Desarrollo

Versión inicial 0.2.0, experimental. No instalar en una bóveda de producción sin pruebas previas.

- Un archivo por día, organizado por año y mes.
- Escritura libre con entradas horarias; propiedades YAML opcionales.
- Sin servicios externos, telemetría ni bases de datos.
- Interfaz adaptable a escritorio y Android.

La carpeta raíz predeterminada es `01_diario`; el destino diario es `01_personal/AAAA/MM` dentro de ella. No se migran notas existentes.

## Instalación de prueba

Copiar únicamente main.js, styles.css y manifest.json a `.obsidian/plugins/diario-personal/` en una bóveda de prueba. Activar el complemento desde los ajustes de Obsidian. Conservar data.json al actualizar.

## Privacidad

No subir notas, adjuntos, configuraciones privadas ni credenciales a este repositorio. La sincronización a una bóveda real no está habilitada todavía.

## Funciones de 0.2.0

Calendario mensual, editor Markdown con detección de conflictos, recopilaciones por período y exportación Markdown/HTML autónomo en `01_diario/Informes`. Los informes no se sobrescriben ni se indexan como entradas. El HTML presenta el Markdown como texto, sin ejecutar contenido ni cargar recursos externos. No se ha probado todavía en Obsidian real.

## 0.2.1

Al añadir texto se muestra el contenido completo del día en modo lectura, antes del campo de escritura. El formulario no vuelve a pedir propiedades si el archivo existe. Se conserva la escritura por adición sin reescribir el texto anterior.

## 0.2.2

Corrección del editor móvil: una sola superficie de desplazamiento al escribir, encabezado y navegación ocultos durante el foco, altura ajustada al viewport visible y restauración al cerrar el teclado. Se aplica a edición y adición de texto. Requiere prueba real en Android.

## 0.2.3

Tarjetas de entradas pulsables en toda su superficie, sin botón de libro separado. Al pulsar se abre la vista completa de la nota, con edición opcional. Previsualizaciones un 10 % más pequeñas y espaciado reducido. No cambia el contenido de las notas.

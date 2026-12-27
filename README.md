# Diario Personal para Obsidian

Complemento local en español para escribir y consultar un diario Markdown. Desarrollo independiente, inspirado en Historia Clínica para Obsidian y HealthDeck (fjordor-dev, MIT).

## Desarrollo

Versión inicial 0.1.0, experimental. No instalar en una bóveda de producción sin pruebas previas.

- Un archivo por día, organizado por año y mes.
- Escritura libre con entradas horarias; propiedades YAML opcionales.
- Sin servicios externos, telemetría ni bases de datos.
- Interfaz adaptable a escritorio y Android.

La carpeta raíz predeterminada es `01_diario`; el destino diario es `01_personal/AAAA/MM` dentro de ella. No se migran notas existentes.

## Instalación de prueba

Copiar únicamente main.js, styles.css y manifest.json a `.obsidian/plugins/diario-personal/` en una bóveda de prueba. Activar el complemento desde los ajustes de Obsidian. Conservar data.json al actualizar.

## Privacidad

No subir notas, adjuntos, configuraciones privadas ni credenciales a este repositorio. La sincronización a una bóveda real no está habilitada todavía.

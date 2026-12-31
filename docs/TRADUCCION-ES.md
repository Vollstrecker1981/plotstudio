# Traducción de PlotStudio al español

El alemán y el inglés están en el código: `t('Deutsch', 'English')` en la interfaz y objetos
`{ de, en }` en los datos. Los errores del motor ya están en `locales/es.po`. El resto está en
`src/core/i18n/es/`, con el texto inglés como clave. Un texto sin traducción aparece en inglés.

Es un solo español neutro para todos los países, con base latinoamericana, que trata de **tú**.

| Archivo en `es/` | Contenido |
|---|---|
| `ui.ts` | interfaz y página del teléfono |
| `names.ts` | materiales, colores, plantillas, cajas, consejos |
| `messages.ts` | algunos textos del motor |
| `tpl.ts` | frases con huecos: `${…}` marca un valor |
| `composed.ts` | frases que el código arma al ejecutar |
| `disambig.ts` | palabras inglesas con dos sentidos, separadas por el alemán (`Zurück/Back`, `Rücken/Back`) |

## Agregar o corregir un texto

1. Para corregir, busca el texto en `es/` y cambia el valor, nunca la clave.
2. Para un texto nuevo, agrega `"English": "Español"` en la tabla que corresponda.
3. Ejecuta `npx vitest run test/i18n-es.test.ts`. La prueba nombra los textos que
   faltan en la interfaz con su archivo y línea. Solo ve los textos que pasan por la traducción: lo que
   el código escribe directamente en la ventana no aparece ahí.

## Palabras

La prueba rechaza las palabras de la última columna.

| Inglés | Español | No usar |
|---|---|---|
| cutter | máquina (de corte) | cortadora, plóter |
| computer | equipo | computadora, ordenador |
| mouse | mouse | ratón |
| mat | base de corte | tapete, esterilla |
| blade | cuchilla | navaja |
| tool holder | portaherramientas | |
| file | archivo | fichero |
| vinyl, film | vinilo | vinil |
| heat transfer vinyl | vinilo textil | |
| backing | respaldo | |
| pen | bolígrafo | |
| pen (tool for drawing paths) | pluma | |
| carrier | lámina de soporte | |
| stencil film | lámina para plantillas | |
| rhinestone template film | lámina para plantillas de strass | |
| baking paper | papel para hornear | papel de horno |
| mirrored | en espejo | reflejado |
| leftover piece | sobrante | |
| weed, weeding box | depilar, marco de depilado | |
| registration marks | marcas de registro | |
| alignment crosses | cruces de alineación | |

Los nombres y las palabras clave de los motivos solo existen en alemán y en inglés, por eso la
búsqueda de motivos pide palabras en inglés. Unos pocos nombres salen igual en español porque la misma
palabra ya está en las tablas (`Cat`, `Star`).

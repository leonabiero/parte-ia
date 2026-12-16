# Parte IA

**English** · [Español](#español)

> Demonstration prototype — do not enter real customer data.

## What it is
Parte IA turns a field technician's **photos and voice note** into a **complete, professional work report** ("parte de trabajo"). It also lists the information that is **missing**, such as unrecorded safety checks, as short follow-up questions. It is built for technicians who maintain electricity networks, fibre networks and EV chargers, and for the supervisors who review their reports.

Live demo: https://leonabiero.github.io/parte-ia/

## How it works
1. Choose the job type: EV charger, electricity network or fibre network.
2. Add 1–4 photos. They are shrunk in the browser (max 1200 px, JPEG) so uploads are fast.
3. Record a voice note (browser speech recognition, best in Chrome) in Spanish, Basque, English or another language, or type the notes.
4. Press **Generar parte**. The AI (Claude Sonnet 5.5 by Anthropic) writes a structured report: Ubicación, Equipo, Avería detectada, Trabajos realizados, Materiales utilizados, Tiempo empleado, Comprobaciones de seguridad, Trabajos pendientes and Observaciones.
5. Answer the follow-up questions and press **Actualizar parte**.
6. **Descargar PDF** uses the browser's "Save as PDF".
7. The **Panel de supervisión** lists all saved reports. Reports with pending work or safety gaps are highlighted.

**Ver ejemplo** shows a complete example report instantly, without using the AI.

Interface languages: Spanish (default), Basque and English. Reports are generated in Spanish by default, or in Basque or English.

## Architecture
- **Website** (`index.html`, `css/`, `js/`): plain HTML, CSS and JavaScript, hosted on GitHub Pages, with no build step and no external libraries. All interface text is in `js/i18n.js`. Reports are stored only in the browser (localStorage).
- **Cloudflare Worker** (`worker/worker.js`): a secure middleman between the website and the Claude API.
  - The API key is stored only as the Cloudflare secret `ANTHROPIC_API_KEY`.
  - It only accepts requests from `https://leonabiero.github.io` and from local testing.
  - It rejects oversized requests and never logs photos or notes.
- `js/config.js` holds the public address of the Worker. It contains no secrets.

## Run it locally
Serve the folder with any static web server. For example, if Python is installed, run this from the project folder:

```
python -m http.server 8000 --bind 127.0.0.1
```

Then open http://127.0.0.1:8000. The example report works without the AI. To generate reports, `js/config.js` must contain the Worker address.

## Deploy the Worker (Cloudflare dashboard)
1. In Cloudflare, go to Workers & Pages → Create → Worker. Name it `parte-ia` and deploy it.
2. Choose Edit code. Replace the code with `worker/worker.js` and deploy again.
3. Go to Settings → Variables and Secrets → Add. Choose type **Secret**, name it `ANTHROPIC_API_KEY`, enter your key and deploy.
4. Put the Worker URL (`https://parte-ia.<account>.workers.dev`) in `js/config.js`.

Built by **Leonseuse Onyango Abiero**.

---

## Español

> Prototipo de demostración — no introducir datos reales de clientes.

### Qué es
Parte IA convierte las **fotos y la nota de voz** de un técnico de campo en un **parte de trabajo completo y profesional**. Además, señala la **información que falta**, como comprobaciones de seguridad no indicadas, mediante preguntas breves. Está pensado para técnicos que mantienen redes eléctricas, redes de fibra y cargadores de vehículo eléctrico, y para los supervisores que revisan sus partes.

Demo: https://leonabiero.github.io/parte-ia/

### Cómo funciona
1. Elige el tipo de trabajo: cargador de VE, red eléctrica o red de fibra.
2. Añade de 1 a 4 fotos. Se reducen en el navegador (máx. 1200 px, JPEG) para que se envíen rápido.
3. Graba una nota de voz (reconocimiento de voz del navegador, mejor en Chrome) en español, euskera, inglés u otro idioma, o escribe las notas.
4. Pulsa **Generar parte**. La IA (Claude Sonnet 5.5, de Anthropic) redacta un parte estructurado: Ubicación, Equipo, Avería detectada, Trabajos realizados, Materiales utilizados, Tiempo empleado, Comprobaciones de seguridad, Trabajos pendientes y Observaciones.
5. Responde a las preguntas y pulsa **Actualizar parte**.
6. **Descargar PDF** usa la opción «Guardar como PDF» del navegador.
7. El **Panel de supervisión** muestra todos los partes guardados y resalta los que tienen pendientes o huecos de seguridad.

**Ver ejemplo** muestra al instante un parte de ejemplo completo, sin usar la IA.

Idiomas de la interfaz: español (por defecto), euskera e inglés. Los partes se generan en español por defecto, o en euskera o inglés.

### Arquitectura
- **Web** (`index.html`, `css/`, `js/`): HTML, CSS y JavaScript sin compilación ni librerías externas, alojada en GitHub Pages. Todos los textos están en `js/i18n.js`. Los partes se guardan solo en el navegador (localStorage).
- **Cloudflare Worker** (`worker/worker.js`): intermediario seguro entre la web y la API de Claude.
  - La clave se guarda solo como secreto de Cloudflare `ANTHROPIC_API_KEY`.
  - Solo acepta peticiones de `https://leonabiero.github.io` y de pruebas locales.
  - Rechaza peticiones demasiado grandes y nunca registra fotos ni notas.

### Ejecutar en local
Sirve la carpeta con cualquier servidor web estático (por ejemplo, `python -m http.server 8000 --bind 127.0.0.1`) y abre http://127.0.0.1:8000.

Creado por **Leonseuse Onyango Abiero**.
